import { networkTime } from "@/engine/networking/motion";
import {
  HELD_POSE_PRIORITY,
  HELD_PRESENTATION_PRIORITY,
  PHYSICS_STEP,
} from "@/engine/physics/frameOrder";
import { applyWorldPose } from "./HeldPose";
import { HeldAim } from "./HeldAim";
import { HeldClearance } from "./HeldClearance";
import { useRef, useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { useRapier, type RapierRigidBody } from "@react-three/rapier";
import { Quaternion, Vector3, Camera, type Vector3Like } from "three";
import type {
  InputCommand,
  InputTimeline,
} from "@/gameplay/player/InputTimeline";
import type { InputFrame } from "@/engine/input/actions";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { HANDLING_CUE, type HandlingSound } from "@/engine/audio/handling";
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
import { INTERACTION_RANGE } from "@/constants/basketball";
import { aimState } from "@/engine/targeting/aimState";
import { autoAimEnabled } from "@/engine/targeting/assistPolicy";

import {
  useEquipmentInput,
  toolAction,
  type ToolAction,
  type EquipmentIntent,
} from "./useEquipmentInput";
const launchVelocity = new Vector3(),
  steered = new Vector3(),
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

  const { aim, targetIndex, camera, input } = useEquipmentInput(
    active,
    timeline,
    behaviors,
    () => {
      cancelCharge();
      releasedVisual.current = -1;
    },
  );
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
    const sight = behaviors[EQUIPMENT[id].kind].hold(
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
    // Solve the grip first. A sweep from the eye to the starting pose
    // would pull a seated ball through the lip of its recess on frame one.
    const variant = EQUIPMENT[id].variant;
    heldPose.current.blendPickup(
      position,
      rotation,
      delta,
      secondsAhead,
      variant === "falcon9" || variant === "kestrel",
    );
    if (delta > 0)
      behaviors[EQUIPMENT[id].kind].heldStep?.(view, position, rotation);
    heldPose.current.set(id, position, rotation);
    heldPose.current.setAim(sight ?? direction, handling.spread);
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

  function sound(body: RapierRigidBody, action: HandlingSound, strength = 1) {
    if (!sync) return;
    const { x, y, z } = body.translation();
    sync.world.emit(HANDLING_CUE, {
      id: crypto.randomUUID(),
      time: networkTime() / 1000,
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
    position.copy(body.translation());
    rotation.set(q.x, q.y, q.z, q.w).normalize();
    // Reserve balls and replay cuts can start in storage or another room.
    if (
      !EQUIPMENT[id].automatic &&
      position.distanceToSquared(stepView.position) <= INTERACTION_RANGE ** 2
    )
      heldPose.current.beginPickup(id, position, rotation);
    else heldPose.current.finishPickup();
    relativeRotation.current.copy(orientation).invert().multiply(rotation);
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
    const firing =
      active &&
      (action === "fire" ||
        (!action &&
          !screenTrigger.current &&
          (buttons.fire || buttons.chargeThrow)));
    // A quick shot still leaves the aimed barrel on its original input tick.
    if (firing) heldPose.current.finishPickup();
    behavior.use({
      camera: toolView,
      id,
      tick: command.tick,
      deadlineMs: command.deadlineMs,
      direction: view?.direction ?? aim(behavior, forward),
      handling,
      autoAim:
        view?.autoAim ?? autoAimEnabled(input.getActiveDevice(), gameConfig),
      targetIndex: view?.targetIndex ?? targetIndex(behavior) ?? -1,
      manualAim: view?.manual ?? aimState.isManualAiming,
      sprinting,
      delta,
      firing,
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

  function swing(orientation: Quaternion, direction: Vector3, target?: number) {
    const look =
      target !== undefined && target >= 0
        ? forward.set(0, 0, -1).applyQuaternion(orientation)
        : direction;
    handling.advance(
      handling.steer(look, direction, target, PHYSICS_STEP, steered),
      PHYSICS_STEP,
    );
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
    swing(context.orientation, context.direction, context.targetIndex);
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
    if (!active && EQUIPMENT[heldEntityRef.current]?.kind !== "gun") return;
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
      if (!active) break;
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
      const view = command.view;
      if (view?.kind === "throw")
        swing(view.orientation, view.direction, view.targetIndex);
      else
        swing(
          camera.quaternion,
          aim(behavior, displayDirection),
          targetIndex(behavior),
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
    if (body && (active || EQUIPMENT[id].kind === "gun")) {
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
