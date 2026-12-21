import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { Group, Vector3, type Texture } from "three";
import { audioManager } from "@/engine/audio/AudioManager";
import { PhysicsLab } from "@/games/physicsLab/PhysicsLab";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { HeldClearance } from "@/gameplay/equipment/HeldClearance";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { usePhysicsAnimation } from "@/engine/physics/usePhysicsAnimation";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { targetingSystem } from "@/engine/targeting/TargetingSystem";
import { aimState } from "@/engine/targeting/aimState";
import { TARGET_KINDS } from "@/engine/targeting/types";
import { screenToWorldDirection } from "@/engine/targeting/screenRay";
import type { RoomProbe } from "@/world/summit/materials/reflections";
import { SummitProps } from "@/world/summit/props";
import { facilityView } from "@/world/summit/architecture/visibility";
import { RoomContents } from "@/world/summit/RoomContents";
import { PropSession } from "./PropSession";
import { createDisplay } from "./display";

const heading = new Vector3(),
  target = new Vector3(),
  gripOffset = new Vector3();
export function WorldProps({
  active,
  probe,
  environment,
  propsRef,
}: {
  active: boolean;
  probe: RoomProbe;
  environment?: Texture;
  propsRef?: React.RefObject<SummitProps | null>;
}) {
  const { rapier, world } = useRapier();
  const { camera, size } = useThree();
  const { myId, sync, getPlayers } = useGameSync();
  const { worldActions, heldEntityRef, heldPropRef, completedEye, outline } =
    useEquipment();
  const session = useRef<PropSession | null>(null);
  const display = useRef<ReturnType<typeof createDisplay> | null>(null);
  const mount = useRef<Group>(null);
  const leader = useRef(true);
  const clearance = useRef<HeldClearance | null>(null);
  useLayoutEffect(() => {
    const parent = mount.current!;
    const props = new SummitProps(rapier, world);
    clearance.current = new HeldClearance(rapier, world);
    if (propsRef) propsRef.current = props;
    const view = createDisplay(props, probe, environment);
    props.onSplash = (point, speed) => {
      view.splash(point, speed);
      audioManager.playBump(
        point.toArray(),
        "splash",
        Math.min(1, speed / 4),
        1.14 - Math.min(0.35, speed * 0.05),
      );
    };
    props.onSplinter = (hit) =>
      audioManager.playWoodBreak([hit.x, hit.y, hit.z]);
    props.onLaunch = (position, speed) =>
      audioManager.playHandling(
        position.toArray(),
        "throw",
        Math.min(1, speed / 16),
      );
    props.onExplosion = (blast) => {
      view.blasts.ignite(blast);
      audioManager.playWeaponSound(blast.origin.toArray(), "explosion");
    };
    const state = new PropSession(
      props,
      sync?.world ?? null,
      myId,
      heldPropRef,
    );
    session.current = state;
    display.current = view;
    view.draw(props, 1, -1);
    parent.add(view.group);
    return () => {
      if (propsRef) propsRef.current = null;
      parent.remove(view.group);
      view.dispose();
      state.dispose();
      session.current = null;
      display.current = null;
    };
  }, [rapier, world, probe, environment, sync, myId, heldPropRef, propsRef]);

  // Resolve the nearest unobstructed prop with the same ray in every room.
  useLayoutEffect(() => {
    const state = session.current!;
    const actions = worldActions.current;
    const point = new Vector3();
    // Capture a stable interaction ID. A queued press can span multiple
    // display frames before the next physics tick consumes it.
    const ids = new Map<number, string>();
    function register(i: number) {
      const id = "prop:pull:" + i;
      actions.set(id, () => {
        if (active && heldEntityRef.current < 0) state.grab(i);
      });
      ids.set(i, id);
    }
    for (const [i, p] of state.props.parts.entries()) {
      register(i);
      if (!p.board)
        p.data.panels?.forEach((_, face) =>
          register(state.props.sheetId(i, face)),
        );
    }
    const unregister = targetingSystem.registerProvider({
      kind: TARGET_KINDS.prop,
      isActive: (ctx) => active && !ctx.isHoldingEquipment,
      collect(_ctx, out, ray) {
        const hit = state.props.pick(ray.origin, ray.direction);
        if (!hit) return;
        ray.at(Math.max(0.1, hit.distance - 0.015), point);
        out.push({
          id: ids.get(hit.id)!,
          index: hit.id,
          kind: TARGET_KINDS.prop,
          point,
          centerHitDistance: hit.distance,
        });
      },
    });
    return () => {
      unregister();
      for (const id of ids.values()) actions.delete(id);
    };
  }, [active, heldEntityRef, worldActions, rapier, world, probe, sync, myId]);

  useFrame((_, dt) => {
    display.current?.update(dt);
    // One writer for the whole facility, independent of room transitions.
    leader.current = true;
    for (const id of getPlayers().keys()) {
      if (id < myId) {
        leader.current = false;
        break;
      }
    }
  }, -0.14);
  useBeforePhysicsStep(() => {
    const state = session.current;
    if (!state) return;
    if (!active || heldEntityRef.current >= 0) state.drop();
    if (state.held >= 0) {
      if (aimState.isManualAiming)
        screenToWorldDirection(
          camera,
          aimState.screenX,
          aimState.screenY,
          size.width / (size.height || 1),
          heading,
        );
      else camera.getWorldDirection(heading);
      // A long display frame can run several solves. Each spring update
      // follows the latest completed player step, even between camera draws.
      const eye = completedEye.current ?? camera.position;
      target.copy(eye).addScaledVector(heading, 2.35);
      const part = state.props.part(state.held);
      if (part) {
        // A detached sheet is pulled by its centre of mass, but its body
        // origin still belongs to the original crate.
        if (part.singleFace !== undefined) {
          gripOffset.copy(part.body.worldCom()).sub(part.position);
          target.sub(gripOffset);
        }
        clearance.current!.constrain(
          part.body,
          eye,
          target,
          part.rotation,
          PHYSICS_STEP,
        );
        if (part.singleFace !== undefined) target.add(gripOffset);
      }
    } else clearance.current?.reset();
    state.before(target);
  });
  const redraw = useRef(true);
  const revision = useRef(-1);
  const interpolation = useRef(1);
  usePhysicsAnimation(
    (dt) => session.current?.after(dt, leader.current) ?? false,
    (alpha) => {
      interpolation.current = alpha;
      redraw.current = true;
    },
  );
  // Sleeping bodies can enter the view or gain focus between physics ticks.
  useFrame(({ camera }) => {
    const state = session.current;
    const displayState = display.current;
    if (!state || !displayState) return;
    const view = facilityView(camera);
    const { selected } = displayState;
    const candidate =
      aimState.targetKind === TARGET_KINDS.prop && state.held < 0
        ? aimState.targetIndex
        : -1;
    if (
      redraw.current ||
      revision.current !== view.revision ||
      selected.id !== candidate
    ) {
      displayState.draw(state.props, interpolation.current, candidate, view);
      redraw.current = false;
      revision.current = view.revision;
    }
    if (selected.geometry) outline.add(selected.geometry, selected.matrix);
  });

  return (
    <>
      <group ref={mount} />
      <RoomContents zone="lab">
        <PhysicsLab
          active={active}
          onReset={() => session.current?.resetLab()}
        />
      </RoomContents>
    </>
  );
}
