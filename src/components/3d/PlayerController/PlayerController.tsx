import { inRange } from "@/constants/range";
import { metrics } from "@/gameplay/metrics";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment";
import type { EquipmentBehaviors } from "@/gameplay/EquipmentBehavior";
import { useRef, useEffect, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { SmoothedPointerLockControls } from "@/components/3d/SmoothedPointerLockControls/SmoothedPointerLockControls";
import {
  RigidBody,
  RapierRigidBody,
  CapsuleCollider,
  useRapier,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
  CoefficientCombineRule,
} from "@react-three/rapier";
import * as THREE from "three";
import { gameConfig } from "@/config";
import { useInput } from "@/input/useInput";
import { aimCursor } from "@/input/aimCursor";
import { updateFieldOfView } from "./fieldOfView";
import { InputTimeline } from "@/gameplay/InputTimeline";
import {
  MAX_PHYSICS_DELTA,
  PHYSICS_STEP,
  PLAYER_VIEW_PRIORITY,
  PLAYER_PRESENTATION_PRIORITY,
} from "@/gameplay/frameOrder";
import { PlayerMovement } from "./playerMovement";
import { audioManager } from "@/audio/AudioManager";
import {
  PLAYER_COLLISION_GROUPS,
  GROUND_RAY_COLLISION_GROUPS,
  PLAYER_MASS,
} from "@/constants/physics";
import {
  useEquipmentController,
  type EquipmentIntent,
} from "@/gameplay/EquipmentController";

const CROUCH_CAM_HEIGHT = 0.3; // eye level above body center when crouched (vs 0.83 standing)

// Ground ray: capsule halfHeight(0.5) + radius(0.5) + small epsilon
const GROUND_RAY_LEN = 1.07;

const _forward = new THREE.Vector3();
export interface Spawn {
  position: [number, number, number];
  yaw: number;
}

export function PlayerController({
  behaviors,
  spawn,
  active,
  beforeInput,
}: {
  behaviors: EquipmentBehaviors;
  spawn: Spawn;
  beforeInput: (deadlineMs: number, position: THREE.Vector3Like) => void;
  active: boolean;
}) {
  const ref = useRef<RapierRigidBody>(null);
  const input = useInput();
  const { heldEntityRef, completedEye } = useEquipment();
  const lastAudioSyncTime = useRef(0);

  const { camera } = useThree();

  const { rapier } = useRapier();
  const groundRay = useRef<InstanceType<typeof rapier.Ray> | null>(null);
  const [timeline] = useState(() => new InputTimeline<EquipmentIntent>());
  const [movement] = useState(() => new PlayerMovement());
  const crouchRef = useRef(0);
  const previousPosition = useRef<THREE.Vector3 | null>(null);
  const phase = useRef(0);

  // Last XZ position where the player was grounded - used to determine shot value (2 vs 3 pts)
  const lastGroundPos = useRef<[number, number]>([0, 0]);
  const stepEquipment = useEquipmentController({
    active,
    lastGroundPos,
    behaviors,
    timeline,
    phase,
  });
  const eyeHeight = () => 0.83 + (CROUCH_CAM_HEIGHT - 0.83) * crouchRef.current;

  useEffect(() => {
    camera.rotation.set(0, spawn.yaw, 0);
    camera.position.set(...spawn.position);
    camera.position.addScaledVector(THREE.Object3D.DEFAULT_UP, 0.83);
  }, [camera, spawn]);

  // Keep the subscription and clock alive across menu, chat and resume.
  useEffect(() => input.observe(timeline), [input, timeline]);
  useBeforePhysicsStep((world) => {
    phase.current -= PHYSICS_STEP;
    const command = timeline.consume();
    if (metrics.enabled)
      for (const edge of command.transitions)
        metrics.delay.add(command.deadlineMs - edge.time);
    const body = ref.current;
    if (!body) return;
    const pos = body.translation();
    // World rules keep advancing while local controls are suspended.
    beforeInput(command.deadlineMs, pos);
    const velocity = body.linvel();
    if (!active) {
      movement.reset();
      previousPosition.current = null;
      if (velocity.x !== 0 || velocity.z !== 0)
        body.setLinvel({ x: 0, y: velocity.y, z: 0 }, false);
      return;
    }
    if (pos.y < -8) {
      const [x, y, z] = spawn.position;
      body.setTranslation({ x, y, z }, true);
      camera.rotation.set(0, spawn.yaw, 0);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      previousPosition.current = null;
      movement.reset();
      return;
    }
    previousPosition.current ??= new THREE.Vector3();
    previousPosition.current.copy(pos);
    const ray = (groundRay.current ??= new rapier.Ray(pos, {
      x: 0,
      y: -1,
      z: 0,
    }));
    ray.origin = pos;
    const hit = world.castRay(
      ray,
      GROUND_RAY_LEN,
      true,
      undefined,
      GROUND_RAY_COLLISION_GROUPS,
    );
    const grounded = Boolean(hit && hit.timeOfImpact <= GROUND_RAY_LEN);
    if (grounded) {
      lastGroundPos.current[0] = pos.x;
      lastGroundPos.current[1] = pos.z;
    }
    body.setLinvel(movement.step(command, grounded, velocity.y), true);
    stepEquipment(command, pos, eyeHeight(), movement.sprinting);
  });

  useAfterPhysicsStep(() => {
    if (!ref.current) return;
    const eye = (completedEye.current ??= new THREE.Vector3());
    eye.copy(ref.current.translation());
    eye.y += eyeHeight();
  });
  function positionEye(eye: THREE.Vector3) {
    if (!ref.current || !active) return;
    const pos = ref.current.translation();
    const previous = previousPosition.current;
    if (previous)
      eye
        .copy(previous)
        .lerp(pos, THREE.MathUtils.clamp(phase.current / PHYSICS_STEP, 0, 1));
    else eye.copy(pos);
    eye.y += eyeHeight();
  }
  useFrame((state, delta) => {
    phase.current =
      Math.max(0, phase.current) + Math.min(delta, MAX_PHYSICS_DELTA);
    if (!ref.current || !active) return;

    // Look has already resolved manual aim. Keep it visible
    // immediately without applying the angular delta a second time on a tick.
    _forward.set(0, 0, -1).applyQuaternion(state.camera.quaternion);
    timeline.setViewYaw(Math.atan2(-_forward.x, -_forward.z));

    const crouchTarget = movement.crouching ? 1 : 0;
    crouchRef.current +=
      (crouchTarget - crouchRef.current) *
      (1 - (1 - 10 * PHYSICS_STEP) ** (delta / PHYSICS_STEP));
    // Targeting samples the latest available pose before consuming input.
    positionEye(state.camera.position);

    const heldId = heldEntityRef.current;
    const item = EQUIPMENT[heldId];
    const magnification =
      aimCursor.active && item
        ? (behaviors[item.kind].aimMagnification?.(heldId) ?? 1)
        : 1;
    updateFieldOfView(
      state.camera as THREE.PerspectiveCamera,
      delta,
      movement.sprinting && !gameConfig.reduceCameraMotion,
      magnification,
    );

    // --- Sync & audio ---
    const now = performance.now();
    const p = state.camera.position;
    const r = state.camera.rotation;

    if (now - lastAudioSyncTime.current > 50) {
      lastAudioSyncTime.current = now;
      const forward = new THREE.Vector3(0, 0, -1).applyEuler(r);
      const up = new THREE.Vector3(0, 1, 0).applyEuler(r);
      audioManager.updateListener(
        [p.x, p.y, p.z],
        [forward.x, forward.y, forward.z],
        [up.x, up.y, up.z],
      );

      audioManager.setRoom(inRange(p) ? "range" : "gym");
    }
  }, PLAYER_VIEW_PRIORITY);

  // A frame can complete zero, one or several steps. Render the camera
  // against the same final pair of poses and remainder as the dynamic world.
  useFrame((state) => {
    if (!active) return;
    positionEye(state.camera.position);
    state.camera.updateMatrixWorld();
  }, PLAYER_PRESENTATION_PRIORITY);

  return (
    <>
      <SmoothedPointerLockControls active={active} />
      <RigidBody
        ref={ref}
        position={spawn.position}
        colliders={false}
        mass={PLAYER_MASS}
        type="dynamic"
        enabledRotations={[false, false, false]}
      >
        <CapsuleCollider
          args={[0.5, 0.5]}
          collisionGroups={PLAYER_COLLISION_GROUPS}
          restitution={0}
          restitutionCombineRule={CoefficientCombineRule.Min}
        />
      </RigidBody>
    </>
  );
}
