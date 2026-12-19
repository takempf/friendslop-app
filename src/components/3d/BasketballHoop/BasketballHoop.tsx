import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  RigidBody,
  CuboidCollider,
  TrimeshCollider,
  type RapierRigidBody,
} from "@react-three/rapier";
import * as THREE from "three";
import { rimEnamel, rimHardware, ringCollider } from "./rim";
import { BASKET_CUE } from "@/games/basketball/scoring";
import { useGameSync } from "@/sync/GameSyncProvider";
import { getPlayerLightColor } from "@/utils/colors";
import { gameConfig } from "@/config";
import { impactRef } from "@/level/impactSurface";
import { BasketballNet } from "@/components/3d/BasketballNet/BasketballNet";
import {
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
const stripWidth = BOARD_WIDTH - 0.05;
const stripHeight = BOARD_HEIGHT - 0.05;
const corner = 0.06;
const stroke = 0.023;
const strip = roundedRect(stripWidth, stripHeight, corner, stroke);
const edges = [-1, 1].flatMap((side) => [
  {
    x: 0,
    y: (side * (stripHeight - stroke)) / 2,
    width: stripWidth - 2 * corner,
    height: stroke,
  },
  {
    x: (side * (stripWidth - stroke)) / 2,
    y: 0,
    width: stroke,
    height: stripHeight - 2 * corner,
  },
]);
const box = roundedRect(
  BACKBOARD_SQUARE_WIDTH,
  BACKBOARD_SQUARE_HEIGHT,
  0.05,
  0.04,
);

// The strip emits into the court. Model the short falloff from its diffuser
// onto the adjacent matte face using the same rounded contour as the lens.
function boardGlow(
  shader: Parameters<THREE.MeshStandardMaterial["onBeforeCompile"]>[0],
) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vBoard;")
    .replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvBoard = position;",
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vBoard;")
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      vec2 q = abs(vBoard.xy) - vec2(${stripWidth / 2 - corner}, ${stripHeight / 2 - corner});
      float outer = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - ${corner};
      float gap = max(0., abs(outer + ${stroke / 2}) - ${stroke / 2});
      // Matte composite inset in a satin metal edge, with a narrow gasket
      // around the diffuser. Filter the reveal as the board recedes.
      float aa = max(.0001, .5*fwidth(outer));
      float rail = smoothstep(.014-aa,.016+aa,outer);
      float seal = 1.-smoothstep(.002-aa,.005+aa,gap);
      float front = step(vBoard.z,0.);
      diffuseColor.rgb *= 1.-.74*seal*front;
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.086,.104,.132),rail);
      float joint = abs(vBoard.z - ${extrusion.depth * 0.58});
      diffuseColor.rgb *= 1.-.78*rail*(1.-smoothstep(.001,.003+fwidth(joint),joint));`,
    )
    .replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor,.36,rail);`,
    )
    .replace(
      "#include <metalnessmap_fragment>",
      `#include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor,.45,rail);`,
    )
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance *= step(vBoard.z, 0.) * (0.8 * exp(-gap * 85.) + 0.2 * exp(-gap * 24.));`,
    );
}

function useScoreLight(hoop: Hoop) {
  const boardMaterial = useRef<THREE.MeshStandardMaterial>(null);
  const { myId, myColorIndex, getPlayers, sync } = useGameSync();
  const remaining = useRef(0);
  const round = useRef("");
  const lens = useRef<THREE.MeshStandardMaterial>(null);
  const lights = useRef<(THREE.RectAreaLight | null)[]>([]);

  // Point totals are shared. The perimeter flash belongs to the scoring end.
  useEffect(() => {
    if (!sync) return;
    return sync.world.listen(BASKET_CUE, (cue) => {
      if (
        cue.end !== hoop.end ||
        typeof cue.shooter !== "number" ||
        cue.round !== sync.world.epoch("scores") ||
        !lens.current
      )
        return;
      const index =
        cue.shooter === myId
          ? myColorIndex
          : (getPlayers().get(cue.shooter)?.colorIndex ?? 0);
      lens.current.emissive.set(getPlayerLightColor(index));
      round.current = cue.round;
      remaining.current = 3;
    });
  }, [sync, hoop, getPlayers, myId, myColorIndex]);

  useFrame((_, dt) => {
    if (!lens.current || remaining.current <= 0) return;
    if (round.current !== sync?.world.epoch("scores")) remaining.current = 0;
    remaining.current = Math.max(0, remaining.current - dt);
    const power = THREE.MathUtils.smoothstep(remaining.current, 0, 0.55);
    lens.current.emissiveIntensity = 1.4 * power;
    if (boardMaterial.current) {
      boardMaterial.current.emissive.copy(lens.current.emissive);
      boardMaterial.current.emissiveIntensity = 0.5 * power;
    }
    for (const light of lights.current) {
      if (!light) continue;
      light.color.copy(lens.current.emissive);
      light.intensity = 22 * power;
    }
  });

  return { boardMaterial, lens, lights };
}

export function BasketballHoop({ hoop }: { hoop: Hoop }) {
  const { end, yaw, faceX, rim } = hoop;

  const { boardMaterial, lens, lights } = useScoreLight(hoop);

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
          ref={impactRef("enamel")}
          args={[BOARD_WIDTH / 2, BOARD_HEIGHT / 2, BOARD_THICKNESS / 2]}
        />
        <mesh
          name="Matte backboard"
          position-z={-extrusion.depth / 2}
          castShadow
          receiveShadow
        >
          <extrudeGeometry args={[board, extrusion]} />
          <meshStandardMaterial
            ref={boardMaterial}
            color="#262930"
            roughness={0.86}
            emissiveIntensity={0}
            onBeforeCompile={boardGlow}
          />
        </mesh>
      </RigidBody>

      {/* Keep the painted box and the lens outside the collision body. */}
      <mesh
        name="Score strip"
        position={[hoop.faceX - hoop.end * 0.002, BOARD_Y, hoop.rim.z]}
        rotation-y={-hoop.yaw}
      >
        <shapeGeometry args={[strip, 6]} />
        <meshStandardMaterial
          ref={lens}
          color="#32383e"
          roughness={0.8}
          emissiveIntensity={0}
          toneMapped={false}
        />
        {/* Area lights emit down local -Z. Turn them out along the lens normal. */}
        {edges.map(({ x, y, width, height }, i) => (
          <rectAreaLight
            key={i}
            ref={(light) => {
              lights.current[i] = light;
            }}
            position={[x, y, 0]}
            rotation-y={Math.PI}
            width={width}
            height={height}
            intensity={0}
          />
        ))}
      </mesh>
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
