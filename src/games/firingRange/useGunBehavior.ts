import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { Euler, Quaternion, Vector3, type Camera } from "three";
import type { EquipmentBehavior } from "@/gameplay/EquipmentBehavior";
import { useEquipment } from "@/gameplay/EquipmentContext";
import {
  HELD_PRESENTATION_PRIORITY,
  PHYSICS_STEP,
} from "@/gameplay/frameOrder";
import { EQUIPMENT } from "@/gameplay/equipment";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { aimState } from "@/targeting/aimState";
import { useRangeSession } from "./FiringRangeProvider";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
  type WeaponState,
} from "./weapons";
import { BASE_FOV } from "@/components/3d/PlayerController/fieldOfView";
import { boreY } from "./gunModels";
import { TARGETS } from "@/constants/range";

const up = new Vector3(0, 1, 0),
  offset = new Vector3(),
  barrel = new Vector3(),
  shotDirection = new Vector3();
const orientation = new Quaternion(),
  poseEuler = new Euler();

const baseScale = Math.tan((BASE_FOV * Math.PI) / 360);
// Use the render projection even when the physics step supplies a pose-only
// camera. Both tracer and model should move inboard on narrow screens.
function gunPose(
  camera: Camera,
  hold: [number, number, number],
  recoil: number,
  reload: boolean,
  bob = 0,
  swing = 0,
) {
  const projection = camera.projectionMatrix.elements;
  const width = Math.min(1, 0.78 / (projection[0] * baseScale));
  const height = 1 / (projection[5] * baseScale);
  offset.set(
    hold[0] * width,
    (hold[1] * (1 + height)) / 2 + bob - (reload ? 0.18 : 0),
    hold[2] + recoil * 0.55 - Math.sin(swing * Math.PI) * 0.35,
  );
  poseEuler.set(
    0.05 + recoil * 1.6 + aimState.screenY * 0.4,
    (0.142 - aimState.screenX * 0.42) * width,
    reload ? -0.4 : 0,
  );
  orientation.setFromEuler(poseEuler);
}
export function useGunBehavior(): EquipmentBehavior {
  const { heldEntityRef, entityGameData, ownerVersions } = useEquipment();
  const range = useRangeSession();
  const camera = useThree((state) => state.camera);
  const { world, rapier } = useRapier();
  // Only the held weapon needs local timers. A new ownership epoch rebuilds
  // them from the shared ammunition, even after a drop and pickup in one frame.
  const equipped = useRef<{
    id: number;
    ownerVersion: number;
    reset: number;
    state: WeaponState;
    lock: number;
    whipUntil: number;
    time: number;
  } | null>(null);
  useFrame(() => {
    // Publish only the final readout after all physics steps in this frame.
    const id = heldEntityRef.current;
    const gun = equipped.current;
    if (!gun || gun.id !== id) return;
    const { state } = gun;
    const hud = document.getElementById("weapon-readout");
    if (!hud) return;
    const def = WEAPONS[EQUIPMENT[id].variant!];
    const text = `${def.name}   ${state.reloadUntil ? "RELOADING" : `${state.ammo} / ${state.reserve}`}   ${state.secondary ? def.secondary : "PRIMARY"}${gun.lock >= 0 ? " [LOCKED]" : ""}`;
    if (hud.textContent !== text) hud.textContent = text;
  }, HELD_PRESENTATION_PRIORITY);
  return {
    preserveStateOnTransfer: true,
    aimTargetKind: "shooting-target",
    aimMagnification: (id) => (EQUIPMENT[id].variant === "dragon" ? 2 : 1),
    hold(ctx, position, rotation) {
      const gun =
        equipped.current?.id === heldEntityRef.current
          ? equipped.current
          : null;
      const state = gun?.state;
      const recoil = state?.recoil ?? 0;
      const bob = ctx.moving ? Math.sin(performance.now() * 0.011) * 0.006 : 0;
      const swing = gun ? Math.max(0, gun.whipUntil - gun.time) / 0.35 : 0;
      const def = WEAPONS[EQUIPMENT[heldEntityRef.current].variant!];
      gunPose(camera, def.hold, recoil, !!state?.reloadUntil, bob, swing);
      position
        .copy(offset)
        .applyQuaternion(ctx.camera.quaternion)
        .add(ctx.camera.position);
      rotation.copy(ctx.camera.quaternion).multiply(orientation);
    },
    use(ctx) {
      const weapon = EQUIPMENT[ctx.id].variant!;
      const def = WEAPONS[weapon];
      // Local weapon deadlines use simulation seconds. Trials and effects
      // still exchange epoch seconds with remote peers.
      const now = ctx.tick * PHYSICS_STEP;
      const rangeTime = range.stepTime;
      const ownership = ownerVersions.current.get(ctx.id) ?? 0;
      const previous = equipped.current;
      if (
        !previous ||
        previous.id !== ctx.id ||
        previous.ownerVersion !== ownership ||
        previous.reset !== range.resetWeapon
      ) {
        const data = entityGameData.current.get(ctx.id);
        const fresh = freshWeapon(weapon);
        if (
          (previous?.reset ?? 0) === range.resetWeapon &&
          data &&
          typeof data.ammo === "number" &&
          typeof data.reserve === "number"
        ) {
          fresh.ammo = Math.max(0, Math.min(def.magazine, data.ammo));
          fresh.reserve = Math.max(0, Math.min(def.reserve, data.reserve));
        }
        equipped.current = {
          id: ctx.id,
          ownerVersion: ownership,
          reset: range.resetWeapon,
          state: fresh,
          lock: -1,
          whipUntil: 0,
          time: now,
        };
      }
      const gun = equipped.current!;
      gun.time = now;
      const { state } = gun;
      if (ctx.secondaryPressed) {
        state.secondary = !state.secondary;
        gun.lock = -1;
      }
      if (ctx.reloadPressed) reloadWeapon(state, weapon, now);
      if (gun.lock >= 0 && !range.target(gun.lock, rangeTime).visible)
        gun.lock = -1;
      // Capture CMP follow-lock by pointing the manual reticle at a target.
      if (weapon === "cmp150" && state.secondary && ctx.manualAim) {
        // Several distant faces can fit in the same cone. Prefer the one under the reticle.
        let best = 0.999;
        for (const i of TARGETS.keys()) {
          const target = range.target(i, rangeTime);
          if (!target.visible) continue;
          const alignment = target.point
            .sub(ctx.camera.position)
            .normalize()
            .dot(ctx.direction);
          if (alignment > best) {
            best = alignment;
            gun.lock = i;
          }
        }
      }
      const firing =
        ctx.firing &&
        (!range.winner ||
          range.winner.owner !== range.myId ||
          rangeTime >= range.winner.start);
      let fired = false;
      if (state.secondary && weapon !== "cmp150") {
        advanceWeapon(state, weapon, now, ctx.delta, false, false);
        if (
          firing &&
          ctx.firePressed &&
          now + 1e-8 >= state.nextShot &&
          !state.reloadUntil
        ) {
          state.nextShot = now + 0.6;
          state.recoil = 0.2;
          if (weapon === "dragon" && state.ammo > 0) {
            const data = {
              ammo: 0,
              reserve: state.reserve,
              mine: true,
              launcher: range.myId,
              armedAt: rangeTime + 0.8,
              expires: rangeTime + 8,
              trialId: range.winner?.id,
              mineId: `${ctx.id}:${rangeTime}`,
            };
            range.launchMine(data.mineId, rangeTime);
            entityGameData.current.set(ctx.id, data);
            ctx.release(
              ctx.direction
                .clone()
                .multiplyScalar(13)
                .add(new Vector3(0, 2.5, 0)),
            );
            return;
          }
          if (weapon === "falcon9") {
            gun.whipUntil = now + 0.35;
            range.shoot(
              ctx.camera.position,
              ctx.direction,
              1.8,
              rangeTime,
              weapon,
              `${ctx.id}:${ctx.tick}`,
            );
          }
        }
      } else {
        fired =
          advanceWeapon(
            state,
            weapon,
            now,
            ctx.delta,
            firing,
            ctx.firePressed,
          ) === 1;
        if (fired) {
          shotDirection.copy(ctx.direction);
          if (weapon === "cmp150" && state.secondary && gun.lock >= 0) {
            const target = range.target(gun.lock, rangeTime);
            const toward = target.point
              .clone()
              .sub(ctx.camera.position)
              .normalize();
            // Follow-lock retains a moving target, but never tracks behind the player.
            if (
              target.visible &&
              toward.dot(ctx.camera.getWorldDirection(barrel)) > 0.35
            )
              shotDirection.copy(toward);
            else gun.lock = -1;
          }
          const spread =
            def.spread * (ctx.manualAim ? 0.3 : 1) * (1 + state.recoil * 5);
          const phase = (state.shots - 1) * 2.399963;
          shotDirection.applyAxisAngle(up, Math.cos(phase) * spread);
          shotDirection.y += Math.sin(phase) * spread;
          shotDirection.normalize();
          const ray = new rapier.Ray(ctx.camera.position, shotDirection);
          const wall = world.castRay(
            ray,
            100,
            true,
            undefined,
            GROUND_RAY_COLLISION_GROUPS,
          );
          const distance = wall?.timeOfImpact ?? 100;
          const hit = range.shoot(
            ctx.camera.position,
            shotDirection,
            distance,
            rangeTime,
            weapon,
            `${ctx.id}:${ctx.tick}`,
          );
          const to =
            hit?.point ??
            shotDirection
              .clone()
              .multiplyScalar(distance)
              .add(ctx.camera.position);
          gunPose(camera, def.hold, state.recoil, false);
          barrel
            .set(0, boreY, def.muzzleZ)
            .applyQuaternion(orientation)
            .add(offset)
            .applyQuaternion(ctx.camera.quaternion)
            .add(ctx.camera.position);
          range.effect(barrel, to, weapon, rangeTime);
        }
      }
      const data = entityGameData.current.get(ctx.id);
      if (
        fired ||
        data?.ammo !== state.ammo ||
        data.reserve !== state.reserve ||
        data.secondary !== state.secondary
      )
        entityGameData.current.set(ctx.id, {
          ...data,
          ...(fired ? { lastFire: rangeTime } : {}),
          ammo: state.ammo,
          reserve: state.reserve,
          secondary: state.secondary,
        });
    },
  };
}
