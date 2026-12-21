import {
  EQUIPMENT_CAPTURE_PRIORITY,
  HELD_POSE_PRIORITY,
  HELD_PRESENTATION_PRIORITY,
  PHYSICS_STEP,
} from "./frameOrder";
import { applyWorldPose } from "./HeldPose";
import { HeldAim } from "./HeldAim";
import { HeldClearance } from "./HeldClearance";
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
import { HANDLING_CUE, type HandlingSound } from "@/audio/handling";
import { useClaimEquipment } from "./useClaimEquipment";
import { useEquipment } from "./EquipmentContext";
import { EQUIPMENT } from "./equipment";
import { fitsRack, placeOnRack, rackClear } from "./racks";
import type {
  EquipmentBehavior,
  EquipmentBehaviors,
  HeldProp,
} from "./EquipmentBehavior";
import {
  BALL_COLLISION_GROUPS,
  HELD_BALL_COLLISION_GROUPS,
} from "@/constants/physics";
import { gameConfig } from "@/config";
import { resolveEquipmentAim } from "./equipmentAim";
import { aimState } from "@/targeting/aimState";
import { TARGET_KINDS } from "@/targeting/types";
import { autoAimEnabled } from "@/targeting/assistPolicy";

const launchVelocity = new Vector3(),
  forward = new Vector3(),
  right = new Vector3(),
  up = new Vector3(0, 1, 0);
const position = new Vector3(),
  rotation = new Quaternion();
const MAX_CHARGE_TICKS = Math.round(2.5 / PHYSICS_STEP);

function liftThrow(degrees: number) {
  right.crossVectors(forward, up).normalize();
  // Looking almost straight up should never pitch a throw behind the player.
  const elevation = Math.acos(Math.min(1, Math.max(-1, forward.y)));
  forward.applyAxisAngle(right, Math.min(elevation, (degrees * Math.PI) / 180));
}

interface ToolAim {
  kind: "tool";
  // Preserve the interpolated eye and zoom that produced the displayed ray.
  origin: Vector3;
  projection: Matrix4;
  direction: Vector3;
  orientation: Quaternion;
  manual: boolean;
  autoAim: boolean;
  targetIndex: number;
}

export type EquipmentIntent =
  | ToolAim
  | { kind: "screen"; activate?: () => void }
  | {
      kind: "interact";
      target: string | null;
      grab: number;
      slot: number;
      reset: boolean;
      holding: number | HeldProp;
      orientation: Quaternion;
    }
  | {
      kind: "throw";
      prop?: HeldProp;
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
  replayFrame,
  phase,
}: {
  lastGroundPos: React.RefObject<[number, number]>;
  behaviors: EquipmentBehaviors;
  active: boolean;
  timeline?: InputTimeline<EquipmentIntent>;
  replayFrame?: InputFrame;
  phase: React.RefObject<number>;
}) {
  const { camera, size } = useThree();
  const input = useInput();
  const { rapier, world } = useRapier();
  const { broadcastReset, sync } = useGameSync();
  const claim = useClaimEquipment();
  const screenTrigger = useRef(false);
  const {
    bodyRefs,
    visualRefs,
    heldEntityRef,
    heldPropRef,
    heldPose,
    worldActions,
    ownedEntityIds,
    screens,
    grabCandidateRef,
    buttonCandidateRef,
    lastThrowRef,
    rackSlots,
    releaseFromRack,
    entityGameData,
  } = useEquipment();

  const [stepView] = useState(() => new Camera());
  const [toolView] = useState(() => new Camera());
  const [handling] = useState(() => new HeldAim());
  const [clearance] = useState(() => new HeldClearance(rapier, world));
  const [displayDirection] = useState(() => new Vector3());
  const chargeTicks = useRef(0);
  const chargingId = useRef<number | HeldProp>(-1);
  const heldItem = () => heldPropRef.current ?? heldEntityRef.current;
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
    if (!timeline) return;
    if (screens.hovered) {
      timeline.setViewContext(undefined);
      timeline.captureActions((edge) => ({
        kind: "screen",
        activate: screens.capture(edge, input.getActiveDevice()),
      }));
      return;
    }
    const holding = heldEntityRef.current;
    const grab = grabCandidateRef.current;
    const item = heldPropRef.current
      ? undefined
      : EQUIPMENT[holding >= 0 ? holding : grab];
    const behavior = item && behaviors[item.kind];
    const autoAim = autoAimEnabled(input.getActiveDevice(), gameConfig);
    const toolAim: ToolAim | undefined = behavior?.use
      ? {
          kind: "tool",
          origin: camera.position.clone(),
          projection: camera.projectionMatrix.clone(),
          direction: aim(behavior, new Vector3()),
          orientation: camera.quaternion.clone(),
          manual: aimState.isManualAiming,
          autoAim,
          targetIndex:
            autoAim && aimState.targetKind === behavior.aimTargetKind
              ? aimState.targetIndex
              : -1,
        }
      : undefined;
    const throwAim =
      behavior && !behavior.use
        ? {
            kind: "throw" as const,
            orientation: camera.quaternion.clone(),
            direction: aim(behavior, new Vector3()),
          }
        : undefined;
    timeline.setViewContext(toolAim ?? throwAim);
    timeline.captureActions(({ action, down }) => {
      if (action === "interact" && down) {
        return {
          kind: "interact",
          target:
            aimState.targetKind === TARGET_KINDS.worldAction ||
            aimState.targetKind === TARGET_KINDS.prop
              ? aimState.targetId
              : null,
          grab,
          slot:
            aimState.targetKind === TARGET_KINDS.rack
              ? aimState.targetIndex
              : -1,
          reset: buttonCandidateRef.current,
          holding: heldItem(),
          orientation: camera.quaternion.clone(),
        };
      }
      // A tap can wait for physics while the reticle keeps moving.
      if (down && action === "chargeThrow") return toolAim;
      if (action === "fire" && down && toolAim) return toolAim;
      if ((action === "fire" && down) || (action === "chargeThrow" && !down))
        return (
          throwAim ?? {
            kind: "throw",
            prop: heldPropRef.current ?? undefined,
            orientation: camera.quaternion.clone(),
            direction: aim({}, new Vector3()),
          }
        );
    });
  }, EQUIPMENT_CAPTURE_PRIORITY);

  function pose(
    id: number,
    frame: InputFrame,
    delta: number,
    view: Camera = camera,
    secondsAhead = 0,
  ) {
    const direction =
      secondsAhead > 0
        ? handling.sample(secondsAhead, displayDirection)
        : handling.direction;
    behaviors[EQUIPMENT[id].kind].hold(
      {
        camera: view,
        direction,
        secondsAhead,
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
    clearance.constrain(
      bodyRefs.current[id]!,
      view.position,
      position,
      rotation,
      delta,
      secondsAhead,
      view.quaternion,
    );
    heldPose.current.set(id, position, rotation);
    heldPose.current.direction.copy(direction);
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

  const soundSequence = useRef(0);
  function sound(body: RapierRigidBody, action: HandlingSound, strength = 1) {
    if (!sync) return;
    const { x, y, z } = body.translation();
    sync.world.emit(HANDLING_CUE, {
      id: `${Date.now()}:${++soundSequence.current}`,
      time: Date.now() / 1000,
      at: [x, y, z],
      action,
      strength,
    });
  }

  function pickup(id: number, body: RapierRigidBody, orientation: Quaternion) {
    cancelCharge();
    releaseFromRack(id);
    heldEntityRef.current = id;
    clearance.reset();
    handling.reset(EQUIPMENT[id].handling, orientation);
    claim(id);
    body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
    body.collider(0)?.setCollisionGroups(HELD_BALL_COLLISION_GROUPS);
    const q = body.rotation();
    relativeRotation.current
      .copy(orientation)
      .invert()
      .multiply(rotation.set(q.x, q.y, q.z, q.w));
    if (!behaviors[EQUIPMENT[id].kind].preserveStateOnTransfer)
      entityGameData.current.delete(id);
  }

  function interact(
    intent: Extract<EquipmentIntent, { kind: "interact" }>,
    frame: InputFrame,
  ) {
    // Dropping a prop takes precedence even when aiming at another pickup
    // or a reset switch. Ignore a delayed drop after a reset.
    const prop = heldPropRef.current;
    if (prop || typeof intent.holding !== "number") {
      if (typeof intent.holding !== "number" && intent.holding !== prop) return;
      prop?.drop();
      cancelCharge();
      return;
    }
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
    if (held >= 0 && intent.slot >= 0) {
      // A remote return may have filled this slot since the press. Keep
      // holding in that case, rather than dropping onto the other item.
      const slot = intent.slot;
      if (
        !fitsRack(id, slot) ||
        rackSlots.current.includes(slot) ||
        !rackClear(rapier, world, body, slot)
      )
        return;
      heldPose.current.release(id, body);
      heldEntityRef.current = -1;
      cancelCharge();
      placeOnRack(rapier, body, rackSlots.current, id, slot);
      sound(body, EQUIPMENT[id].kind === "basketball" ? "rackBall" : "rackGun");
    } else if (held >= 0) {
      // Preserve the gathered pose on a drop, even during a charge.
      if (!heldPose.current.get(id)) pose(id, frame, 0);
      detach(id, body, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    } else {
      pickup(id, body, intent.orientation);
      sound(body, "pickup");
      return;
    }
    if (!behaviors[EQUIPMENT[id].kind].preserveStateOnTransfer)
      entityGameData.current.delete(id);
  }

  function updateTool(
    id: number,
    body: RapierRigidBody,
    command: InputCommand<EquipmentIntent>,
    sprinting: boolean,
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
      handling,
      autoAim:
        view?.autoAim ?? autoAimEnabled(input.getActiveDevice(), gameConfig),
      targetIndex: view?.targetIndex ?? -1,
      manualAim: view?.manual ?? aimState.isManualAiming,
      sprinting,
      delta,
      firing:
        action === "fire" ||
        (!action &&
          !screenTrigger.current &&
          (buttons.fire || buttons.chargeThrow)),
      firePressed: action === "fire",
      reloadPressed: action === "reload",
      secondaryPressed: action === "secondary",
      constrain(position, rotation) {
        clearance.constrain(
          body,
          toolView.position,
          position,
          rotation,
          0,
          delta,
          toolView.quaternion,
        );
      },
      release(velocity) {
        pose(id, command.frame, 0, toolView);
        detach(id, body, velocity, { x: 0, y: 0, z: 0 });
        sound(body, "throw");
        lastThrowRef.current = { idx: id, time: performance.now() };
      },
    });
  }

  function launch(
    id: number,
    body: RapierRigidBody,
    behavior: Extract<EquipmentBehavior, { use?: never }>,
    context: Extract<EquipmentIntent, { kind: "throw" }>,
    frame: InputFrame,
    charge: number | null,
  ) {
    stepView.quaternion.copy(context.orientation);
    handling.advance(context.direction, PHYSICS_STEP);
    pose(id, frame, PHYSICS_STEP, stepView);
    forward.copy(handling.direction);
    const ratio = charge ?? 0.5;
    const settings = behavior.throwSettings();
    const speed =
      settings.minThrowSpeed +
      (settings.maxThrowSpeed - settings.minThrowSpeed) * ratio;
    liftThrow(charge === null ? 0 : settings.throwArcDeg);
    detach(
      id,
      body,
      launchVelocity.copy(forward).multiplyScalar(speed),
      right.multiplyScalar(speed * settings.throwSpinMult),
    );
    sound(body, "throw", ratio);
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
    sprinting = false,
    supplied?: number | void,
  ) {
    releasedVisual.current = -1;
    if (command.cancelled || heldItem() !== chargingId.current) cancelCharge();
    const { frame, transitions } = command;
    if (command.cancelled) screenTrigger.current = false;
    stepView.position.set(origin.x, origin.y + eyeHeight, origin.z);
    stepView.projectionMatrix.copy(camera.projectionMatrix);
    if (typeof supplied === "number" && heldItem() === -1) {
      const body = bodyRefs.current[supplied];
      if (body) {
        pickup(supplied, body, camera.quaternion);
        // Start at the grip so the kinematic body never sweeps from the rack.
        stepView.quaternion.copy(camera.quaternion);
        pose(supplied, frame, 0, stepView);
        body.setTranslation(position, true);
        body.setRotation(rotation, true);
        sound(body, "pickup");
      }
    }
    // Keep discrete actions ordered relative to pickup, drop and terminals.
    // Each held tool receives exactly one elapsed step, including catch-up.
    let advancedTool = -1;
    for (const edge of transitions) {
      const { action, down, context } = edge;
      if (down && (action === "fire" || action === "chargeThrow"))
        screenTrigger.current = context?.kind === "screen";
      if (context?.kind === "screen") {
        if (
          action === "interact" ||
          action === "fire" ||
          action === "chargeThrow"
        )
          cancelCharge();
        context.activate?.();
        continue;
      }
      if (action === "interact" && down && context?.kind === "interact") {
        interact(context, frame);
        continue;
      }
      const id = heldEntityRef.current;
      const body = bodyRefs.current[id];
      const prop = heldPropRef.current;
      if (!body && !prop) continue;
      const behavior = body && behaviors[EQUIPMENT[id].kind];
      if (body && behavior?.use) {
        const action = toolAction(edge, command);
        if (action) {
          updateTool(
            id,
            body,
            command,
            sprinting,
            advancedTool === id ? 0 : PHYSICS_STEP,
            action,
            context,
          );
          advancedTool = id;
        }
        continue;
      }
      if (action === "chargeThrow" && down) {
        chargingId.current = prop ?? id;
        chargeTicks.current = 0;
        continue;
      }
      if (context?.kind !== "throw" || (context.prop && context.prop !== prop))
        continue;
      // RT sends both edges at the same timestamp. Keep its press available
      // for charging and only toss immediately on a dedicated Fire binding.
      if (
        action === "fire" &&
        transitions.some(
          (other) =>
            other.action === "chargeThrow" &&
            other.down &&
            other.time === edge.time,
        )
      )
        continue;
      if (action === "chargeThrow" && chargingId.current !== (prop ?? id))
        continue;
      const charge =
        action === "fire" ? null : chargeTicks.current / MAX_CHARGE_TICKS;
      if (prop) {
        forward.copy(context.direction);
        if (charge !== null) liftThrow(gameConfig.throwArcDeg);
        prop.launch(forward, charge);
        cancelCharge();
      } else if (body && behavior && !behavior.use) {
        launch(id, body, behavior, context, frame, charge);
      }
    }
    if (chargingId.current !== -1 && chargingId.current === heldItem())
      chargeTicks.current = Math.min(MAX_CHARGE_TICKS, chargeTicks.current + 1);
    const id = heldEntityRef.current;
    const body = bodyRefs.current[id];
    if (!body) return;
    const behavior = behaviors[EQUIPMENT[id].kind];
    if (!behavior.use) {
      handling.advance(
        command.view?.kind === "throw"
          ? command.view.direction
          : aim(behavior, forward),
        PHYSICS_STEP,
      );
    } else if (advancedTool !== id) {
      updateTool(id, body, command, sprinting, PHYSICS_STEP);
      if (heldEntityRef.current !== id) return;
    }
    stepView.quaternion.copy(camera.quaternion);
    pose(id, frame, PHYSICS_STEP, stepView);
    body.setNextKinematicTranslation(position);
    body.setNextKinematicRotation(rotation);
  }

  useFrame(() => {
    const id = heldEntityRef.current;
    const body = bodyRefs.current[id];
    if (chargingId.current !== heldItem()) cancelCharge();
    if (active && body) {
      // Even a frame with no physics step must follow the current eye. Zero
      // elapsed time keeps dribbling, sounds and wind-up on the physics clock.
      pose(
        id,
        replayFrame ?? input.getFrame(),
        0,
        camera,
        Math.max(0, Math.min(PHYSICS_STEP, phase.current)),
      );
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
