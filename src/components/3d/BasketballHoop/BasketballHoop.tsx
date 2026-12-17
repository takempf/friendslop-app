import { useEffect, useRef, useState } from "react";
import { extend, useFrame } from "@react-three/fiber";
import {
  RigidBody,
  CuboidCollider,
  type RapierRigidBody,
  useAfterPhysicsStep,
} from "@react-three/rapier";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BASKET_CUE } from "@/games/basketball/scoring";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { useGameSync } from "@/sync/GameSyncProvider";
import { getPlayerLightColor } from "@/utils/colors";
import { gameConfig } from "@/config";
import { BasketballNet } from "@/components/3d/BasketballNet/BasketballNet";
import {
  BALL_COUNT,
  type Hoop,
  BOARD_Y,
  BOARD_WIDTH,
  BOARD_HEIGHT,
  BOARD_THICKNESS,
  RIM_Y,
  RIM_RADIUS,
  RIM_BRACKET_LENGTH,
  BACKBOARD_SQUARE_WIDTH,
  BACKBOARD_SQUARE_HEIGHT,
} from "@/constants/basketball";

const orange = "#ff560b";
const unlit = new THREE.Color("#444a50");
const RoundedBox = extend(RoundedBoxGeometry);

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
const strip = roundedRect(BOARD_WIDTH - 0.05, BOARD_HEIGHT - 0.05, 0.06, 0.023);
const box = roundedRect(
  BACKBOARD_SQUARE_WIDTH,
  BACKBOARD_SQUARE_HEIGHT,
  0.05,
  0.04,
);

function ScoreLight({ hoop }: { hoop: Hoop }) {
  const { myId, myColorIndex, getPlayers, sync } = useGameSync();
  const remaining = useRef(0);
  const round = useRef("");
  const lens = useRef<THREE.MeshBasicMaterial>(null);
  const light = useRef<THREE.PointLight>(null);

  // Point totals are shared. The perimeter flash belongs to the scoring end.
  useEffect(() => {
    if (!sync) return;
    return sync.world.listen(BASKET_CUE, (cue) => {
      if (
        cue.end !== hoop.end ||
        typeof cue.shooter !== "number" ||
        cue.round !== sync.world.epoch("scores") ||
        !light.current
      )
        return;
      const index =
        cue.shooter === myId
          ? myColorIndex
          : (getPlayers().get(cue.shooter)?.colorIndex ?? 0);
      light.current.color.set(getPlayerLightColor(index));
      round.current = cue.round;
      remaining.current = 3;
    });
  }, [sync, hoop, getPlayers, myId, myColorIndex]);

  useFrame((_, dt) => {
    if (!lens.current || !light.current || remaining.current <= 0) return;
    if (round.current !== sync?.world.epoch("scores")) remaining.current = 0;
    remaining.current = Math.max(0, remaining.current - dt);
    const power = THREE.MathUtils.smoothstep(remaining.current, 0, 0.55);
    lens.current.color.lerpColors(unlit, light.current.color, power);
    light.current.intensity = 2.4 * power;
  });

  return (
    <>
      <mesh
        name="Score strip"
        position={[hoop.faceX - hoop.end * 0.002, BOARD_Y, hoop.rim.z]}
        rotation-y={-hoop.yaw}
      >
        <shapeGeometry args={[strip, 6]} />
        <meshBasicMaterial ref={lens} color={unlit} toneMapped={false} />
      </mesh>
      <pointLight
        ref={light}
        position={[hoop.faceX - hoop.end * 0.48, BOARD_Y, hoop.rim.z]}
        intensity={0}
        distance={3.5}
      />
    </>
  );
}

export function BasketballHoop({ hoop }: { hoop: Hoop }) {
  const { end, yaw, faceX, rim } = hoop;
  const { bodyRefs, ownedEntityIds } = useEquipment();

  // Create a static target for the spotlight to point at the hoop rim
  const [lightTarget] = useState(() => {
    const obj = new THREE.Object3D();
    obj.position.copy(rim);
    return obj;
  });

  // Refs for live restitution updates via Rapier API
  const backboardRbRef = useRef<RapierRigidBody>(null);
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

  // Apply each funnel impulse once per physics tick.
  useAfterPhysicsStep(() => {
    bodyRefs.current.forEach((ballRef, i) => {
      if (!ballRef || i >= BALL_COUNT || !ownedEntityIds.current.has(i)) return;
      const pos = ballRef.translation();
      const vel = ballRef.linvel();

      // Net funnel: strictly below rim, width matches the net cylinder
      if (
        ballRef.isDynamic() &&
        vel.y < 0 &&
        pos.y < RIM_Y &&
        pos.y >= RIM_Y - 0.45
      ) {
        const dx = pos.x - rim.x;
        const dz = pos.z - rim.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist < RIM_RADIUS * 1.15 && dist > 0.01) {
          ballRef.applyImpulse(
            {
              x: -dx * gameConfig.funnelStrength,
              y: 0,
              z: -dz * gameConfig.funnelStrength,
            },
            true,
          );
        }
      }
    });
  });

  return (
    <>
      {/* Backboard - 72" × 42" × 3" (1.83 × 1.07 × 0.075m) */}
      <RigidBody
        ref={backboardRbRef}
        type="fixed"
        position={[faceX + (end * BOARD_THICKNESS) / 2, BOARD_Y, rim.z]}
        rotation={[0, yaw, 0]}
        colliders={false}
        restitution={gameConfig.backboardRestitution}
      >
        <CuboidCollider
          args={[BOARD_WIDTH / 2, BOARD_HEIGHT / 2, BOARD_THICKNESS / 2]}
        />
        <mesh
          name="Matte backboard"
          position-z={-extrusion.depth / 2}
          castShadow
          receiveShadow
        >
          <extrudeGeometry args={[board, extrusion]} />
          <meshStandardMaterial color="#20232a" roughness={0.86} />
        </mesh>
      </RigidBody>

      <ScoreLight hoop={hoop} />
      {/* Keep the painted box and the lens outside the collision body. */}
      <mesh
        position={[
          faceX - end * 0.002,
          RIM_Y + BACKBOARD_SQUARE_HEIGHT / 2,
          rim.z,
        ]}
        rotation-y={-yaw}
      >
        <shapeGeometry args={[box, 6]} />
        <meshBasicMaterial color={orange} toneMapped={false} />
      </mesh>

      <RigidBody
        ref={rimRbRef}
        type="fixed"
        position={rim}
        rotation={[0, yaw, 0]}
        colliders="trimesh"
        restitution={gameConfig.rimRestitution}
      >
        {/* Keep the bracket on the same body and restitution as the rim. */}
        <mesh
          position={[0, -0.025, RIM_RADIUS + RIM_BRACKET_LENGTH / 2]}
          castShadow
          receiveShadow
        >
          <RoundedBox args={[0.14, 0.065, RIM_BRACKET_LENGTH, 2, 0.012]} />
          <meshStandardMaterial
            color={orange}
            emissive={orange}
            emissiveIntensity={0.36}
            roughness={0.42}
          />
        </mesh>
        <mesh name="Rim" rotation={[-Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[RIM_RADIUS, 0.02, 12, 64]} />
          <meshStandardMaterial
            color={orange}
            emissive={orange}
            emissiveIntensity={0.56}
            roughness={0.36}
            toneMapped={false}
          />
        </mesh>
      </RigidBody>

      {/* Net — visually simulated spring net with ball drag physics */}
      <BasketballNet position={rim.toArray()} />

      {/* Main spotlight to highlight the goal area */}
      <spotLight
        position={[rim.x - end, rim.y + 5, rim.z]}
        angle={0.6}
        penumbra={0.5}
        intensity={90}
        target={lightTarget}
      />
      <primitive object={lightTarget} />
    </>
  );
}
