import {
  EQUIPMENT_CAPTURE_PRIORITY,
  HELD_POSE_PRIORITY,
  HELD_PRESENTATION_PRIORITY,
  PHYSICS_STEP,
} from "./frameOrder";
import { applyWorldPose } from "./HeldPose";
import { useRef, useEffect, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier, type RapierRigidBody } from "@react-three/rapier";
import {
  Quaternion,
  Vector3,
  Camera,
  type Vector3Like,
  type Matrix4,
} from "three";
import type { InputCommand, InputTimeline } from "./InputTimeline";
import type { ButtonTransition, InputFrame } from "@/input/actions";
import { useInput } from "@/input/useInput";
import { useGameSync } from "@/sync/GameSyncProvider";
import { useEquipment } from "./EquipmentContext";
import { EQUIPMENT } from "./equipment";
import type {
  EquipmentBehavior,
  EquipmentBehaviors,
} from "./EquipmentBehavior";
import {
  BALL_COLLISION_GROUPS,
  HELD_BALL_COLLISION_GROUPS,
} from "@/constants/physics";
import { gameConfig } from "@/config";
import { resolveEquipmentAim } from "./equipmentAim";
import { aimState } from "@/targeting/aimState";

const launchVelocity = new Vector3(),
  forward = new Vector3(),
  right = new Vector3(),
  up = new Vector3(0, 1, 0);
const position = new Vector3(),
  rotation = new Quaternion();
const MAX_CHARGE_TICKS = Math.round(2.5 / PHYSICS_STEP);

interface ToolAim {
  kind: "tool";
  // Preserve the interpolated eye and zoom that produced the displayed ray.
  origin: Vector3;
  projection: Matrix4;
  direction: Vector3;
  orientation: Quaternion;
  manual: boolean;
}

export type EquipmentIntent =
  | ToolAim
  | {
      kind: "interact";
      target: string | null;
      grab: number;
      reset: boolean;
      holding: number;
      orientation: Quaternion;
    }
  | {
      kind: "release";
      orientation: Quaternion;
      direction: Vector3;
    };

type ToolAction = "fire" | "reload" | "secondary";

function toolAction(
  { action, down, time }: ButtonTransition,
  command: InputCommand,
): ToolAction | undefined {
  if (!down) return;
  if (action === "fire" || action === "reload" || action === "secondary")
    return action;
  // One trigger can map to both actions, even on a tap that ended before
  // the tick. Only treat charge as a separate fire binding when unaliased.
  if (action !== "chargeThrow" || command.frame.buttons.fire) return;
  if (
    command.transitions.some(
      (edge) => edge.action === "fire" && edge.down && edge.time === time,
    )
  )
    return;
  return "fire";
}

/** The player calls this hook's step with the same command as locomotion.
 * Display frames supply targeting and the latest first-person presentation. */
export function useEquipmentController({
  lastGroundPos,
  behaviors,
  active,
  timeline,
  phase,
}: {
  lastGroundPos: React.RefObject<[number, number]>;
  behaviors: EquipmentBehaviors;
  active: boolean;
  timeline: InputTimeline<EquipmentIntent>;
  phase: React.RefObject<number>;
}) {
  const { camera, size } = useThree();
  const input = useInput();
  const { rapier } = useRapier();
  const { myId, remoteEntityStates, broadcastReset } = useGameSync();
  const {
    bodyRefs,
    visualRefs,
    heldEntityRef,
    heldPose,
    worldActions,
    ownedEntityIds,
    ownerVersions,
    ownerIds,
    grabCandidateRef,
    buttonCandidateRef,
    lastThrowRef,
    releaseFromSpawn,
    entityGameData,
  } = useEquipment();

  const [stepView] = useState(() => new Camera());
  const [toolView] = useState(() => new Camera());
  const chargeTicks = useRef(0);
  const chargingId = useRef(-1);
  const releasedVisual = useRef(-1);
  const relativeRotation = useRef(new Quaternion());
  const meter = useRef<HTMLElement | null>(null),
    fill = useRef<HTMLElement | null>(null);
  useEffect(() => {
    meter.current = document.getElementById("throw-meter");
    fill.current = document.getElementById("throw-meter-fill");
  }, []);

  function cancelCharge() {
    chargingId.current = -1;
    chargeTicks.current = 0;
  }

  function aim(
    behavior: Pick<EquipmentBehavior, "use" | "aimTargetKind">,
    out: Vector3,
  ) {
    return resolveEquipmentAim(
      camera,
      size.width / (size.height || 1),
      aimState,
      behavior,
      input.getActiveDevice(),
      gameConfig,
      out,
    );
  }

  useFrame(() => {
    if (!active) {
      cancelCharge();
      releasedVisual.current = -1;
      return;
    }
    const holding = heldEntityRef.current;
    const grab = grabCandidateRef.current;
    const item = EQUIPMENT[holding >= 0 ? holding : grab];
    const behavior = item && behaviors[item.kind];
    const toolAim: ToolAim | undefined = behavior?.use
      ? {
          kind: "tool",
          origin: camera.position.clone(),
          projection: camera.projectionMatrix.clone(),
          direction: aim(behavior, new Vector3()),
          orientation: camera.quaternion.clone(),
          manual: aimState.isManualAiming,
        }
      : undefined;
    timeline.setViewContext(toolAim);
    timeline.captureActions(({ action, down }) => {
      if (action === "interact" && down) {
        return {
          kind: "interact",
          target:
            aimState.targetKind === "world-action" ? aimState.targetId : null,
          grab,
          reset: buttonCandidateRef.current,
          holding,
          orientation: camera.quaternion.clone(),
        };
      }
      // A tap can wait for physics while the reticle keeps moving.
      if (down && (action === "fire" || action === "chargeThrow"))
        return toolAim;
      if (action !== "chargeThrow" || down || behavior?.use) return;
      return {
        kind: "release",
        orientation: camera.quaternion.clone(),
        direction: aim(behavior ?? {}, new Vector3()),
      };
    });
  }, EQUIPMENT_CAPTURE_PRIORITY);

  function pose(
    id: number,
    frame: InputFrame,
    delta: number,
    view: Camera = camera,
  ) {
    behaviors[EQUIPMENT[id].kind].hold(
      {
        camera: view,
        delta,
        moving: Math.hypot(frame.moveX, frame.moveY) > 0.1,
        moveX: frame.moveX,
        charging: id === chargingId.current,
        chargeSeconds: chargeTicks.current * PHYSICS_STEP,
        bodyY: view.position.y - 0.83,
        relativeRotation: relativeRotation.current,
      },
      position,
      rotation,
    );
    heldPose.current.set(id, position, rotation);
  }

  function detach(
    id: number,
    body: RapierRigidBody,
    velocity: Vector3Like,
    spin: Vector3Like,
  ) {
    heldPose.current.release(id, body);
    releasedVisual.current = id;
    body.setBodyType(rapier.RigidBodyType.Dynamic, true);
    body.setGravityScale(1, true);
    body.collider(0)?.setCollisionGroups(BALL_COLLISION_GROUPS);
    body.setLinvel(velocity, true);
    body.setAngvel(spin, true);
    heldEntityRef.current = -1;
    cancelCharge();
  }

  function interact(
    intent: Extract<EquipmentIntent, { kind: "interact" }>,
    frame: InputFrame,
  ) {
    if (intent.target !== null) {
      worldActions.current.get(intent.target)?.();
      return;
    }
    const held = heldEntityRef.current;
    // Losing authority while a drop is queued must never turn it into a grab.
    if (intent.holding >= 0 && held !== intent.holding) return;
    const id = held >= 0 ? held : intent.grab;
    const body = bodyRefs.current[id];
    if (!body) {
      if (held < 0 && intent.reset) broadcastReset();
      return;
    }
    if (held >= 0) {
      // Preserve the gathered pose on a drop, even during a charge.
      if (!heldPose.current.get(id)) pose(id, frame, 0);
      detach(id, body, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    } else {
      cancelCharge();
      releaseFromSpawn(id);
      heldEntityRef.current = id;
      ownerIds.current.set(id, myId);
      ownedEntityIds.current.add(id);
      ownerVersions.current.set(
        id,
        Math.max(
          remoteEntityStates.current.get(id)?.ownerVersion ?? 0,
          ownerVersions.current.get(id) ?? 0,
        ) + 1,
      );
      body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
      body.collider(0)?.setCollisionGroups(HELD_BALL_COLLISION_GROUPS);
      const q = body.rotation();
      relativeRotation.current
        .copy(intent.orientation)
        .invert()
        .multiply(rotation.set(q.x, q.y, q.z, q.w));
    }
    if (!behaviors[EQUIPMENT[id].kind].preserveStateOnTransfer)
      entityGameData.current.delete(id);
  }

  function updateTool(
    id: number,
    body: RapierRigidBody,
    command: InputCommand<EquipmentIntent>,
    delta: number,
    action?: ToolAction,
    context = command.view,
  ) {
    const behavior = behaviors[EQUIPMENT[id].kind];
    if (!behavior.use) return;
    const view = context?.kind === "tool" ? context : undefined;
    toolView.position.copy(view?.origin ?? camera.position);
    toolView.quaternion.copy(view?.orientation ?? camera.quaternion);
    toolView.projectionMatrix.copy(view?.projection ?? camera.projectionMatrix);
    const { buttons } = command.frame;
    behavior.use({
      camera: toolView,
      id,
      tick: command.tick,
      deadlineMs: command.deadlineMs,
      direction: view?.direction ?? aim(behavior, forward),
      manualAim: view?.manual ?? aimState.isManualAiming,
      moving: Math.hypot(command.frame.moveX, command.frame.moveY) > 0.1,
      delta,
      firing:
        action === "fire" || (!action && (buttons.fire || buttons.chargeThrow)),
      firePressed: action === "fire",
      reloadPressed: action === "reload",
      secondaryPressed: action === "secondary",
      release(velocity) {
        pose(id, command.frame, 0, toolView);
        detach(id, body, velocity, { x: 0, y: 0, z: 0 });
        lastThrowRef.current = { idx: id, time: performance.now() };
      },
    });
  }

  function launch(
    id: number,
    body: RapierRigidBody,
    behavior: Extract<EquipmentBehavior, { use?: never }>,
    context: Extract<EquipmentIntent, { kind: "release" }>,
    frame: InputFrame,
  ) {
    stepView.quaternion.copy(context.orientation);
    pose(id, frame, PHYSICS_STEP, stepView);
    forward.copy(context.direction);
    const ratio = chargeTicks.current / MAX_CHARGE_TICKS;
    const settings = behavior.throwSettings();
    const speed =
      settings.minThrowSpeed +
      (settings.maxThrowSpeed - settings.minThrowSpeed) * ratio;
    right.crossVectors(forward, up).normalize();
    forward.applyAxisAngle(right, (settings.throwArcDeg * Math.PI) / 180);
    detach(
      id,
      body,
      launchVelocity.copy(forward).multiplyScalar(speed),
      right.multiplyScalar(speed * settings.throwSpinMult),
    );
    behavior.onThrow({
      camera: stepView,
      id,
      body,
      direction: forward,
      chargeRatio: ratio,
      groundPosition: lastGroundPos.current,
    });
    lastThrowRef.current = { idx: id, time: performance.now() };
  }

  function stepEquipment(
    command: InputCommand<EquipmentIntent>,
    origin: Vector3Like,
    eyeHeight: number,
  ) {
    releasedVisual.current = -1;
    if (command.cancelled || heldEntityRef.current !== chargingId.current)
      cancelCharge();
    const { frame, transitions } = command;
    stepView.position.set(origin.x, origin.y + eyeHeight, origin.z);
    stepView.projectionMatrix.copy(camera.projectionMatrix);
    // Keep discrete actions ordered relative to pickup, drop and terminals.
    // Each held tool receives exactly one elapsed step, including catch-up.
    let advancedTool = -1;
    for (const edge of transitions) {
      const { action, down, context } = edge;
      if (action === "interact" && down && context?.kind === "interact") {
        interact(context, frame);
        continue;
      }
      const id = heldEntityRef.current;
      const body = bodyRefs.current[id];
      if (!body) continue;
      const behavior = behaviors[EQUIPMENT[id].kind];
      if (behavior.use) {
        const action = toolAction(edge, command);
        if (action) {
          updateTool(
            id,
            body,
            command,
            advancedTool === id ? 0 : PHYSICS_STEP,
            action,
            context,
          );
          advancedTool = id;
        }
        continue;
      }
      if (action !== "chargeThrow") continue;
      if (down) {
        chargingId.current = id;
        chargeTicks.current = 0;
      } else if (chargingId.current === id && context?.kind === "release") {
        launch(id, body, behavior, context, frame);
      } else cancelCharge();
    }
    const id = heldEntityRef.current;
    const body = bodyRefs.current[id];
    if (!body) return;
    if (behaviors[EQUIPMENT[id].kind].use && advancedTool !== id) {
      updateTool(id, body, command, PHYSICS_STEP);
      if (heldEntityRef.current !== id) return;
    }
    if (chargingId.current === id)
      chargeTicks.current = Math.min(MAX_CHARGE_TICKS, chargeTicks.current + 1);
    stepView.quaternion.copy(camera.quaternion);
    pose(id, frame, PHYSICS_STEP, stepView);
    body.setNextKinematicTranslation(position);
    body.setNextKinematicRotation(rotation);
  }

  useFrame(() => {
    const id = heldEntityRef.current;
    const body = bodyRefs.current[id];
    if (chargingId.current !== id) cancelCharge();
    if (active && body) {
      // Even a frame with no physics step must follow the current eye. Zero
      // elapsed time keeps dribbling, sounds and wind-up on the physics clock.
      pose(id, input.getFrame(), 0);
    }
    if (meter.current && fill.current) {
      const ratio = chargeTicks.current / MAX_CHARGE_TICKS;
      meter.current.style.display = ratio > 0 ? "flex" : "none";
      fill.current.style.width = `${ratio * 100}%`;
      fill.current.style.background = `hsl(${Math.round((1 - ratio) * 120)}, 90%, 45%)`;
    }
  }, HELD_POSE_PRIORITY);
  // Rapier overwrites body objects during its render-frame interpolation, even
  // on frames with no fixed step. Restore only the local held presentation last.
  useFrame(() => {
    const id = heldEntityRef.current;
    heldPose.current.present(id, visualRefs.current[id]?.parent);
    const released = releasedVisual.current;
    if (released < 0 || id >= 0 || !ownedEntityIds.current.has(released))
      return;
    const body = bodyRefs.current[released];
    const visual = visualRefs.current[released]?.parent;
    if (!body || !visual) return;
    // Rapier stores the old kinematic transform before our before-step
    // callback. Replace only that starting point for the first dynamic tick.
    const alpha = Math.max(0, Math.min(1, phase.current / PHYSICS_STEP));
    const start = heldPose.current;
    const q = body.rotation();
    position.copy(body.translation()).lerp(start.position, 1 - alpha);
    rotation.set(q.x, q.y, q.z, q.w).slerp(start.rotation, 1 - alpha);
    applyWorldPose(visual, position, rotation);
  }, HELD_PRESENTATION_PRIORITY);
  return stepEquipment;
}
