import * as THREE from "three";
import {
  RigidBody,
  BallCollider,
  useAfterPhysicsStep,
  useRapier,
} from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { useGameSync } from "@/sync/GameSyncProvider";
import {
  BALL_RADIUS,
  BALL_MASS,
  COURT,
  BALL_COUNT,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import { courtHeight } from "@/level/court";
import { impactTags } from "@/level/impactSurface";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import {
  sharedOutlineMat,
  sharedStrokeMat,
  updateOutlineResolution,
} from "@/utils/outlineMaterial";
import { audioManager } from "@/audio/AudioManager";
import { createBasketballs } from "./basketball";
import { createBallShadows } from "./shadows";

type BounceSurface = "floor" | "wall" | "backboard" | "rim" | "window";

function detectSurface(
  pos: { y: number; z: number },
  tag: unknown,
): BounceSurface {
  // The lower backboard overlaps the rim's strike zone on bank shots.
  if (tag === impactTags.backboard) return "backboard";
  if (tag === impactTags.rim) return "rim";

  // Floor: ball centre is near ground level (floor surface at y=0)
  if (pos.y < BALL_RADIUS + 0.15) return "floor";

  if (Math.abs(pos.z - COURT.z - COURT.halfWidth) < 0.35 && pos.y < courtHeight)
    return "window";

  return "wall";
}

export function Basketballs({ environment }: { environment?: THREE.Texture }) {
  const { rapier } = useRapier();
  const {
    bodyRefs,
    ownedEntityIds,
    registerVisual,
    visualRefs,
    grabCandidateRef,
    rackSlots,
    releaseFromRack,
  } = useEquipment();
  const { broadcastSoundEvent } = useGameSync();
  const outlines = useRef<(THREE.Group | null)[]>([]);
  const [ball] = useState(() => createBasketballs(environment));
  const [shadows] = useState(createBallShadows);
  useEffect(
    () => () => {
      ball.dispose();
      shadows.geometry.dispose();
      shadows.material.dispose();
    },
    [ball, shadows],
  );

  // Velocity sampled at end of each frame — used as pre-collision speed estimate
  const prevVelocities = useRef(
    RACK_SLOT_POSITIONS.map(() => ({ x: 0, y: 0, z: 0 })),
  );
  // Debounce each surface independently so the rim can follow the board immediately.
  const physicsTime = useRef(0);
  useAfterPhysicsStep((world) => {
    physicsTime.current += world.timestep;
  });
  const lastBounce = useRef(
    RACK_SLOT_POSITIONS.map((): Partial<Record<BounceSurface, number>> => ({})),
  );

  useFrame(({ gl }) => {
    // The reset button also uses these screen-space outline materials.
    updateOutlineResolution(gl);
    const candidate = grabCandidateRef.current;
    for (let i = 0; i < BALL_COUNT; i++) {
      const outline = outlines.current[i];
      if (outline) outline.visible = i === candidate;
      const ballRef = bodyRefs.current[i];
      if (!ballRef) continue;

      const slot = rackSlots.current[i];
      if (slot >= 0) {
        // --- Rack ball: keep kinematic at slot position ---
        const sp = RACK_SLOT_POSITIONS[slot];
        const p = ballRef.translation();
        const dx = p.x - sp[0];
        const dy = p.y - sp[1];
        const dz = p.z - sp[2];
        const distanceSq = dx * dx + dy * dy + dz * dz;
        if (distanceSq > 0.09) {
          // Ball has moved more than 0.3m from its slot — someone grabbed it
          releaseFromRack(i);
        } else {
          if (
            ballRef.bodyType() !== rapier.RigidBodyType.KinematicPositionBased
          ) {
            ballRef.setBodyType(
              rapier.RigidBodyType.KinematicPositionBased,
              true,
            );
          }
          // Rapier interpolates from the pose saved before the input tick.
          // A return is instantaneous, even on frames between physics steps.
          const visual = visualRefs.current[i]?.parent;
          if (visual) {
            visual.position.fromArray(sp);
            visual.quaternion.identity();
          }
          // Resting rack positions round to floats in Rapier.
          if (distanceSq > 1e-10)
            ballRef.setNextKinematicTranslation({
              x: sp[0],
              y: sp[1],
              z: sp[2],
            });
        }
      } else {
        // Snapshot velocity after physics step — available as pre-collision speed next frame
        const v = ballRef.linvel();
        prevVelocities.current[i] = v;
      }
    }
  });

  return (
    <>
      <mesh
        name="Court ball shadows"
        geometry={shadows.geometry}
        material={shadows.material}
        onBeforeRender={() => shadows.update(visualRefs.current)}
      />
      {RACK_SLOT_POSITIONS.map((pos, i) => (
        <RigidBody
          key={i}
          ref={(ref: RapierRigidBody | null) => {
            bodyRefs.current[i] = ref;
          }}
          type="kinematicPosition"
          position={pos}
          colliders={false}
          mass={BALL_MASS}
          userData={impactTags.ball}
          restitution={0.84} // drops 72" → bounces 49–54" (≈0.84)
          friction={0.8} // rubber on hardwood — friction transmits spin forces on contact
          linearDamping={0.07} // translational air drag
          angularDamping={0.4} // spin decays in air; Rapier friction handles spin↔surface interaction
          onCollisionEnter={({ other }) => {
            if (!ownedEntityIds.current.has(i)) return;
            const ballRef = bodyRefs.current[i];
            if (!ballRef?.isDynamic()) return;
            const p = ballRef.translation();
            const surface = detectSurface(p, other.rigidBody?.userData);
            const now = physicsTime.current;
            const last = lastBounce.current[i];
            if (now - (last[surface] ?? -Infinity) < 0.08) return;
            last[surface] = now;

            const pv = prevVelocities.current[i];
            const impactSpeed = Math.sqrt(
              pv.x * pv.x + pv.y * pv.y + pv.z * pv.z,
            );

            const bpos: [number, number, number] = [p.x, p.y, p.z];
            audioManager.playBounceSound(bpos, surface, impactSpeed);
            broadcastSoundEvent({
              id: (Date.now() * 1000 + Math.random() * 1000) | 0,
              pos: bpos,
              surface,
              speed: impactSpeed,
            });
          }}
        >
          <BallCollider
            args={[BALL_RADIUS]}
            collisionGroups={BALL_COLLISION_GROUPS}
          />

          <mesh
            ref={(mesh) => registerVisual(i, mesh)}
            geometry={ball.geometry}
            {...ball.cover(i)}
            castShadow
            receiveShadow
          >
            <group
              ref={(group) => {
                outlines.current[i] = group;
              }}
              visible={false}
            >
              <mesh
                renderOrder={1}
                geometry={ball.geometry}
                material={sharedStrokeMat}
              />
              <mesh
                renderOrder={2}
                geometry={ball.geometry}
                material={sharedOutlineMat}
              />
            </group>
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}
