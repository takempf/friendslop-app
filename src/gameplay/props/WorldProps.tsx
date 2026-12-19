import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { Group, Vector3 } from "three";
import { audioManager } from "@/audio/AudioManager";
import { PhysicsLab } from "@/games/physicsLab/PhysicsLab";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { usePhysicsAnimation } from "@/gameplay/usePhysicsAnimation";
import { useGameSync } from "@/sync/GameSyncProvider";
import { targetingSystem } from "@/targeting/TargetingSystem";
import { aimState } from "@/targeting/aimState";
import { screenToWorldDirection } from "@/targeting/screenRay";
import type { RoomProbe } from "@/level/reflections";
import { SummitProps } from "@/level/props";
import { PropSession } from "./PropSession";
import { createDisplay } from "./display";

const heading = new Vector3(),
  target = new Vector3();
export function WorldProps({
  active,
  probe,
  propsRef,
}: {
  active: boolean;
  probe: RoomProbe;
  propsRef?: React.RefObject<SummitProps | null>;
}) {
  const { rapier, world } = useRapier();
  const { camera, size } = useThree();
  const { myId, sync, getPlayers } = useGameSync();
  const { worldActions, heldEntityRef, heldPropRef, completedEye } =
    useEquipment();
  const session = useRef<PropSession | null>(null);
  const display = useRef<ReturnType<typeof createDisplay> | null>(null);
  const mount = useRef<Group>(null);
  const leader = useRef(true);
  useLayoutEffect(() => {
    const parent = mount.current!;
    const props = new SummitProps(rapier, world);
    if (propsRef) propsRef.current = props;
    const view = createDisplay(props, probe);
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
  }, [rapier, world, probe, sync, myId, heldPropRef, propsRef]);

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
      kind: "world-action",
      isActive: (ctx) => active && !ctx.isHoldingEquipment,
      collect(ctx, out) {
        ctx.camera.getWorldDirection(heading);
        const hit = state.props.pick(ctx.cameraPosition, heading);
        if (!hit) return;
        point
          .copy(ctx.cameraPosition)
          .addScaledVector(heading, Math.max(0.1, hit.distance - 0.015));
        out.push({
          id: ids.get(hit.id)!,
          kind: "world-action",
          point,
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
      target
        .copy(completedEye.current ?? camera.position)
        .addScaledVector(heading, 2.35);
    }
    state.before(target);
  });
  usePhysicsAnimation(
    (dt) => session.current?.after(dt, leader.current) ?? false,
    (alpha) => {
      const state = session.current;
      if (state) display.current?.draw(state.props, alpha, state.held);
    },
  );

  return (
    <>
      <group ref={mount} />
      <PhysicsLab active={active} onReset={() => session.current?.resetLab()} />
    </>
  );
}
