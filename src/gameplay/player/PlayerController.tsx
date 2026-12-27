import { metrics } from "@/gameplay/metrics";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import type { EquipmentBehaviors } from "@/gameplay/equipment/EquipmentBehavior";
import { useRef, useEffect, useLayoutEffect, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { SmoothedPointerLockControls } from "@/gameplay/player/SmoothedPointerLockControls";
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
import { impactTags } from "@/gameplay/impacts/impactSurface";
import { useInput } from "@/engine/input/useInput";
import { aimCursor } from "@/engine/input/aimCursor";
import { updateFieldOfView } from "./fieldOfView";
import { InputTimeline } from "@/gameplay/player/InputTimeline";
import {
  physicsRemainder,
  PHYSICS_STEP,
  PLAYER_VIEW_PRIORITY,
  PLAYER_PRESENTATION_PRIORITY,
} from "@/engine/physics/frameOrder";
import { PlayerMovement } from "./playerMovement";
import {
  PLAYER_COLLISION_GROUPS,
  GROUND_RAY_COLLISION_GROUPS,
  PLAYER_MASS,
} from "@/constants/physics";
import { useEquipmentController } from "@/gameplay/equipment/EquipmentController";
import { type EquipmentIntent } from "@/gameplay/equipment/useEquipmentInput";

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
  beforeInput: (
    deadlineMs: number,
    position: THREE.Vector3Like,
  ) => number | void;
  active: boolean;
}) {
  const ref = useRef<RapierRigidBody>(null);
  const visual = useRef<THREE.Object3D>(null);
  const input = useInput();
  const { heldEntityRef, completedEye, screens } = useEquipment();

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

  // Set the spawn view before the first frame, even while the menu is open.
  useLayoutEffect(() => {
    camera.rotation.set(0, spawn.yaw, 0);
    camera.position.set(...spawn.position);
    camera.position.addScaledVector(THREE.Object3D.DEFAULT_UP, 0.83);
    camera.updateMatrixWorld();
  }, [camera, spawn]);

  // Keep the subscription and clock alive across menu, chat and resume.
  useEffect(() => input.observe(timeline), [input, timeline]);
  useBeforePhysicsStep((world) => {
    const command = timeline.consume(metrics.trace);
    const body = ref.current;
    if (!body) return;
    const pos = body.translation();
    // World rules keep advancing while local controls are suspended.
    const pickup = beforeInput(command.deadlineMs, pos);
    const velocity = body.linvel();
    if (!active) {
      // Menus suspend controls, not the multiplayer simulation.
      stepEquipment(command, pos, eyeHeight());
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
    if (screens.focused) {
      movement.reset();
      command.frame.moveX = command.frame.moveY = 0;
      body.setLinvel({ x: 0, y: velocity.y, z: 0 }, true);
    } else body.setLinvel(movement.step(command, grounded, velocity.y), true);
    stepEquipment(command, pos, eyeHeight(), movement.sprinting, pickup);
  });

  useAfterPhysicsStep(() => {
    if (!ref.current) return;
    const eye = (completedEye.current ??= new THREE.Vector3());
    eye.copy(ref.current.translation());
    metrics.trace?.bodyStep(previousPosition.current, eye);
    eye.y += eyeHeight();
  });
  useFrame((state, delta) => {
    const elapsed = phase.current + delta;
    phase.current = physicsRemainder(phase.current, delta);
    if (!ref.current || !active) return;

    // Look has already resolved manual aim. Keep it visible
    // immediately without applying the angular delta a second time on a tick.
    _forward.set(0, 0, -1).applyQuaternion(state.camera.quaternion);
    timeline.setViewYaw(Math.atan2(-_forward.x, -_forward.z));

    const crouchTarget = movement.crouching ? 1 : 0;
    crouchRef.current +=
      (crouchTarget - crouchRef.current) *
      (1 - (1 - 10 * PHYSICS_STEP) ** (delta / PHYSICS_STEP));
    // Targeting precedes physics. Preview the current pair only as far as
    // the latest completed pose, without predicting movement through walls.
    const eye = state.camera.position;
    const pos = ref.current.translation();
    if (previousPosition.current && elapsed < PHYSICS_STEP)
      eye.copy(previousPosition.current).lerp(pos, elapsed / PHYSICS_STEP);
    else eye.copy(pos);
    eye.y += eyeHeight();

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
  }, PLAYER_VIEW_PRIORITY);

  // Rapier updates the body's scene transform even on zero-step frames.
  // Follow it directly, keeping look independent and skipping the stale
  // pre-teleport pose until a new pair exists after a respawn.
  useFrame((state) => {
    if (!active || !ref.current) return;
    const eye = state.camera.position;
    if (visual.current && previousPosition.current)
      visual.current.getWorldPosition(eye);
    else eye.copy(ref.current.translation());
    eye.y += eyeHeight();
    state.camera.updateMatrixWorld();
  }, PLAYER_PRESENTATION_PRIORITY);

  return (
    <>
      <SmoothedPointerLockControls active={active} screens={screens} />
      <RigidBody
        ref={ref}
        position={spawn.position}
        colliders={false}
        mass={PLAYER_MASS}
        userData={impactTags.player}
        type="dynamic"
        enabledRotations={[false, false, false]}
      >
        <object3D ref={visual} />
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
