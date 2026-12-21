import * as THREE from "three";
import {
  RigidBody,
  BallCollider,
  useAfterPhysicsStep,
  useRapier,
} from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useFrame } from "@react-three/fiber";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { ChallengeContext } from "@/games/basketball/challenge/challenge";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import {
  BALL_RADIUS,
  BALL_MASS,
  COURT,
  BALL_IDS,
  CHALLENGE_BALL_IDS,
  RACK_BALL_IDS,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import { courtHeight } from "@/world/summit/fixtures/court";
import { impactTags } from "@/gameplay/impacts/impactSurface";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import {
  sharedOutlineMat,
  sharedStrokeMat,
} from "@/engine/rendering/outlineMaterial";
import { audioManager } from "@/engine/audio/AudioManager";
import { createBasketballs } from "./basketball";
import { createBallShadows } from "./shadows";

type BounceSurface = "floor" | "wall" | "backboard" | "rim" | "window";

function showIssuedBall(mesh: THREE.Object3D | null, slot: number) {
  if (mesh) mesh.visible = slot < 0;
}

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
    registerBody,
    registerVisual,
    visualRefs,
    grabCandidateRef,
    heldEntityRef,
    rackSlots,
    releaseFromRack,
  } = useEquipment();
  const { broadcastSoundEvent, remoteEntityStates } = useGameSync();
  const game = useContext(ChallengeContext);
  const [reserve, setReserve] = useState(false);
  const ids = reserve ? BALL_IDS : RACK_BALL_IDS;
  // Rapier removes the bodies on unmount without passing null to their refs.
  useLayoutEffect(() => {
    if (!reserve) for (const id of CHALLENGE_BALL_IDS) registerBody(id, null);
  }, [reserve, registerBody]);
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
  const prevVelocities = useRef(BALL_IDS.map(() => ({ x: 0, y: 0, z: 0 })));
  // Debounce each surface independently so the rim can follow the board immediately.
  const physicsTime = useRef(0);
  useAfterPhysicsStep((world) => {
    physicsTime.current += world.timestep;
  });
  const lastBounce = useRef(
    BALL_IDS.map((): Partial<Record<BounceSurface, number>> => ({})),
  );

  useFrame(() => {
    // Rapier interpolates even disabled bodies. Mount this stock only for a
    // local or remote round and keep it until the last rebound has settled.
    if (game) {
      const needed =
        game.active ||
        CHALLENGE_BALL_IDS.some((id) => {
          if (rackSlots.current[id] < 0) return true;
          const remote = remoteEntityStates.current.get(id);
          return (
            remote &&
            remote.rackSlot === undefined &&
            !ownedEntityIds.current.has(id)
          );
        });
      if (needed !== reserve) setReserve(needed);
    }
    const candidate = heldEntityRef.current < 0 ? grabCandidateRef.current : -1;
    for (const [index, i] of ids.entries()) {
      const outline = outlines.current[i];
      if (outline) outline.visible = i === candidate;
      const ballRef = bodyRefs.current[i];
      if (!ballRef) continue;

      const slot = rackSlots.current[i];
      if (EQUIPMENT[i].automatic) {
        showIssuedBall(visualRefs.current[i], slot);
        if (slot >= 0) continue;
      }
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
        prevVelocities.current[index] = v;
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
      {ids.map((i, index) => (
        <RigidBody
          key={i}
          ref={(ref: RapierRigidBody | null) => {
            registerBody(i, ref);
            if (ref && EQUIPMENT[i].automatic && rackSlots.current[i] >= 0)
              ref.setEnabled(false);
          }}
          type="kinematicPosition"
          position={EQUIPMENT[i].spawn}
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
            const last = lastBounce.current[index];
            if (now - (last[surface] ?? -Infinity) < 0.08) return;
            last[surface] = now;

            const pv = prevVelocities.current[index];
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
            {...(EQUIPMENT[i].automatic ? ball.competition : ball.cover(i))}
            visible={!EQUIPMENT[i].automatic}
            castShadow
            receiveShadow
          >
            {!EQUIPMENT[i].automatic && (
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
            )}
          </mesh>
        </RigidBody>
      ))}
    </>
  );
}
