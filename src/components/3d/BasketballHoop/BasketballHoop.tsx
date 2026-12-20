import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  RigidBody,
  CuboidCollider,
  TrimeshCollider,
  type RapierRigidBody,
  useAfterPhysicsStep,
} from "@react-three/rapier";
import * as THREE from "three";
import { rimEnamel, rimHardware, ringCollider } from "./rim";
import { createBackboardDisplay } from "./backboard";
import { BACKBOARD_CUE, BASKET_CUE } from "@/games/basketball/scoring";
import { useGameSync } from "@/sync/GameSyncProvider";
import { COLOR_POOL } from "@/utils/colors";
import { useEquipment } from "@/gameplay/EquipmentContext";
import type { SessionRecord } from "@/sync/ISharedWorld";
import { gameConfig } from "@/config";
import { impactRef, impactTags } from "@/level/impactSurface";
import type { Daylight } from "@/level/Daylight";
import { BasketballNet } from "@/components/3d/BasketballNet/BasketballNet";
import {
  type Hoop,
  BALL_COUNT,
  BOARD_Y,
  BOARD_WIDTH,
  BOARD_HEIGHT,
  BOARD_THICKNESS,
  RIM_Y,
  RIM_RADIUS,
  RIM_BRACKET_LENGTH,
  BACKBOARD_SQUARE_WIDTH,
  BACKBOARD_SQUARE_HEIGHT,
  BACKBOARD_SQUARE_RADIUS,
  BACKBOARD_SQUARE_STROKE,
} from "@/constants/basketball";

const orange = "#ff560b";

// One closed contour for the bevel and both edges of each painted strip.
function roundedRect(w: number, h: number, radius: number, stroke = 0) {
  const path = new THREE.Shape();
  const x = w / 2 - radius,
    y = h / 2 - radius;
  const half = Math.PI / 2;
  path.absarc(x, y, radius, 0, half, false);
  path.absarc(-x, y, radius, half, 2 * half, false);
  path.absarc(-x, -y, radius, 2 * half, 3 * half, false);
  path.absarc(x, -y, radius, 3 * half, 4 * half, false);
  path.closePath();
  if (stroke) {
    const inside = roundedRect(w - 2 * stroke, h - 2 * stroke, radius - stroke);
    path.holes.push(new THREE.Path(inside.getPoints(6).reverse()));
  }
  return path;
}

const bevel = 0.009;
const board = roundedRect(
  BOARD_WIDTH - 2 * bevel,
  BOARD_HEIGHT - 2 * bevel,
  0.085 - bevel,
);
const extrusion = {
  depth: BOARD_THICKNESS - 2 * bevel,
  bevelSize: bevel,
  bevelThickness: bevel,
  bevelSegments: 4,
  curveSegments: 6,
};
// Give the satin paint a small rolled edge that catches the overhead lights.
const paintEdge = 0.002;
const box = roundedRect(
  BACKBOARD_SQUARE_WIDTH - 2 * paintEdge,
  BACKBOARD_SQUARE_HEIGHT - 2 * paintEdge,
  BACKBOARD_SQUARE_RADIUS - paintEdge,
  BACKBOARD_SQUARE_STROKE - 2 * paintEdge,
);
const paint = {
  depth: 0.001,
  bevelSize: paintEdge,
  bevelThickness: 0.001,
  bevelSegments: 2,
  curveSegments: 6,
};

function useBackboard(end: Hoop["end"], sky?: Daylight) {
  const body = useRef<RapierRigidBody>(null);
  const spill = useRef<THREE.RectAreaLight>(null);
  const [display] = useState(createBackboardDisplay);
  const { myId, myColorIndex, getPlayers, sync } = useGameSync();
  const { bodyRefs, ownedEntityIds, entityGameData } = useEquipment();
  const touching = useRef(0);
  const world = sync?.world;

  // Read the solved point in board-local metres on every fixed step. A ball
  // can already have bounced clear by the end of a multi-step render frame.
  useAfterPhysicsStep((physics) => {
    if (!world || !body.current?.numColliders()) return;
    const board = body.current.collider(0);
    let contacts = 0;
    physics.contactPairsWith(board, (other) => {
      const ball = other.parent();
      if (!ball?.isDynamic()) return;
      const id = bodyRefs.current.indexOf(ball);
      if (id < 0 || id >= BALL_COUNT || !ownedEntityIds.current.has(id)) return;
      physics.contactPair(board, other, (manifold, flipped) => {
        if (!manifold.numContacts()) return;
        const bit = 1 << id;
        if (touching.current & bit) {
          contacts |= bit;
          return;
        }
        if (manifold.contactImpulse(0) <= 0) return;
        const point = flipped
          ? manifold.localContactPoint2(0)
          : manifold.localContactPoint1(0);
        if (!point) return;
        contacts |= bit;
        const shot = entityGameData.current.get(id);
        world.emit(BACKBOARD_CUE, {
          id: `${end}:${id}:${Date.now()}`,
          round: shot?.round ?? world.epoch("scores"),
          shooter: shot?.shooter ?? myId,
          colorIndex: shot ? shot.colorIndex : myColorIndex,
          end,
          x: point.x,
          y: point.y,
        });
      });
    });
    touching.current = contacts;
  });

  useEffect(() => {
    if (!world) return;
    let round = world.epoch("scores");
    const color = (cue: SessionRecord) => {
      if (
        cue.end !== end ||
        cue.round !== round ||
        typeof cue.shooter !== "number"
      )
        return;
      const { colorIndex } = cue;
      if (
        typeof colorIndex === "number" &&
        Number.isInteger(colorIndex) &&
        colorIndex >= 0 &&
        colorIndex < COLOR_POOL.length
      )
        return colorIndex;
      // Older clients only sent the shooter ID.
      return cue.shooter === myId
        ? myColorIndex
        : (getPlayers().get(cue.shooter)?.colorIndex ?? 0);
    };
    const stopHits = world.listen(BACKBOARD_CUE, (cue) => {
      const index = color(cue);
      const { x, y } = cue;
      if (
        index !== undefined &&
        typeof x === "number" &&
        Math.abs(x) <= BOARD_WIDTH / 2 &&
        typeof y === "number" &&
        Math.abs(y) <= BOARD_HEIGHT / 2
      )
        display.hit(x, y, index);
    });
    const stopScores = world.listen(BASKET_CUE, (cue) => {
      const index = color(cue);
      if (index === undefined) return;
      // Older peers only supplied a color. Don't guess the shot value.
      const { points } = cue;
      display.score(index, points === 2 || points === 3 ? points : undefined);
    });
    const stopReset = world.subscribe(() => {
      if (round === world.epoch("scores")) return;
      round = world.epoch("scores");
      display.clear();
    }, "scores");
    return () => {
      stopHits();
      stopScores();
      stopReset();
    };
  }, [world, end, getPlayers, myId, myColorIndex, display]);

  useFrame((_, dt) => {
    if (spill.current) display.update(dt, spill.current, sky?.night);
  });
  return { body, spill, display };
}

export function BasketballHoop({ hoop, sky }: { hoop: Hoop; sky?: Daylight }) {
  const { end, yaw, faceX, rim } = hoop;

  const { body: backboardRbRef, spill, display } = useBackboard(end, sky);

  // Refs for live restitution updates via Rapier API
  const rimRbRef = useRef<RapierRigidBody>(null);
  const prevBackboardRest = useRef(gameConfig.backboardRestitution);
  const prevRimRest = useRef(gameConfig.rimRestitution);

  useFrame(() => {
    // Live restitution update: poll for debug config changes and push to Rapier colliders
    if (
      backboardRbRef.current &&
      gameConfig.backboardRestitution !== prevBackboardRest.current
    ) {
      prevBackboardRest.current = gameConfig.backboardRestitution;
      const n = backboardRbRef.current.numColliders();
      for (let i = 0; i < n; i++)
        backboardRbRef.current
          .collider(i)
          .setRestitution(gameConfig.backboardRestitution);
    }
    if (rimRbRef.current && gameConfig.rimRestitution !== prevRimRest.current) {
      prevRimRest.current = gameConfig.rimRestitution;
      const n = rimRbRef.current.numColliders();
      for (let i = 0; i < n; i++)
        rimRbRef.current.collider(i).setRestitution(gameConfig.rimRestitution);
    }
  });

  return (
    <>
      {/* Backboard - 72" × 42" × 3" (1.83 × 1.07 × 0.075m) */}
      <RigidBody
        ref={backboardRbRef}
        userData={impactTags.backboard}
        type="fixed"
        position={[faceX + (end * BOARD_THICKNESS) / 2, BOARD_Y, rim.z]}
        rotation={[0, yaw, 0]}
        colliders={false}
        restitution={gameConfig.backboardRestitution}
      >
        <CuboidCollider
          ref={impactRef("enamel")}
          args={[BOARD_WIDTH / 2, BOARD_HEIGHT / 2, BOARD_THICKNESS / 2]}
        />
        <mesh
          name="LED backboard"
          position-z={-extrusion.depth / 2}
          castShadow
          receiveShadow
        >
          <extrudeGeometry args={[board, extrusion]} />
          <meshStandardMaterial
            color="#262930"
            roughness={0.86}
            onBeforeCompile={display.compile}
          />
        </mesh>
        {/* The negative Z face points into the court at both ends. */}
        <rectAreaLight
          ref={spill}
          position-z={-BOARD_THICKNESS / 2 - 0.002}
          intensity={0}
        />
      </RigidBody>

      {/* Keep the painted target just above the diffuser. */}
      <mesh
        name="Backboard target"
        position={[
          faceX - end * 0.002,
          RIM_Y + BACKBOARD_SQUARE_HEIGHT / 2,
          rim.z,
        ]}
        rotation-y={-yaw}
      >
        <extrudeGeometry args={[box, paint]} />
        <meshStandardMaterial color="#ffffff" roughness={0.32} />
      </mesh>

      <RigidBody
        ref={rimRbRef}
        userData={impactTags.rim}
        type="fixed"
        position={rim}
        rotation={[0, yaw, 0]}
        colliders={false}
        restitution={gameConfig.rimRestitution}
      >
        {/* A smooth play surface keeps small fasteners out of the ball physics. */}
        <TrimeshCollider ref={impactRef("steel")} args={ringCollider} />
        <CuboidCollider
          ref={impactRef("steel")}
          args={[0.048, 0.026, (RIM_BRACKET_LENGTH - 0.01) / 2]}
          position={[0, -0.03, RIM_RADIUS + (RIM_BRACKET_LENGTH + 0.01) / 2]}
        />
        <mesh name="Rim" geometry={rimEnamel} castShadow receiveShadow>
          <meshStandardMaterial
            vertexColors
            color={orange}
            emissive={orange}
            emissiveIntensity={0.045}
            roughness={0.34}
            metalness={0.09}
            toneMapped={false}
          />
        </mesh>
        <mesh
          name="Rim hardware"
          geometry={rimHardware}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            vertexColors
            metalness={0.54}
            roughness={0.34}
          />
        </mesh>
      </RigidBody>

      <BasketballNet position={rim.toArray()} />
    </>
  );
}
