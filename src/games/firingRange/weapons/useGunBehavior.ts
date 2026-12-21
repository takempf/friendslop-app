import { inRange } from "@/constants/range";
import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import type { EquipmentBehavior } from "@/gameplay/equipment/EquipmentBehavior";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import {
  HELD_PRESENTATION_PRIORITY,
  PHYSICS_STEP,
} from "@/engine/physics/frameOrder";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { useRangeCast } from "@/games/firingRange/useRangeRules";
import {
  GunPose,
  leadTarget,
  sprintProgress,
  type EquippedGun,
} from "./gunPose";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";
import { Recoil } from "./recoil";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";
import { TARGETS } from "@/constants/range";

export function useGunBehavior(armStrength?: number): EquipmentBehavior {
  const { heldEntityRef, entityGameData, ownerVersions } = useEquipment();
  const range = useRangeSession();
  const cast = useRangeCast();
  const [pose] = useState(() => new GunPose());
  const [recoil] = useState(() => new Recoil());
  const [ray] = useState(() => new Vector3());
  // Only the held weapon needs local timers. A new ownership epoch rebuilds
  // them from the shared ammunition, even after a drop and pickup in one frame.
  const equipped = useRef<EquippedGun | null>(null);
  useFrame(() => {
    // Publish only the final readout after all physics steps in this frame.
    const id = heldEntityRef.current;
    const gun = equipped.current;
    if (!gun || gun.id !== id) return;
    const { state } = gun;
    const hud = document.getElementById("weapon-readout");
    if (!hud) return;
    const variant = EQUIPMENT[id].variant!;
    const def = WEAPONS[variant];
    const status =
      variant === "cmp150" && state.secondary && !gun.autoAim
        ? " [AUTO AIM OFF]"
        : gun.lock >= 0
          ? " [LOCKED]"
          : "";
    const text = `${def.name}   ${state.reloadUntil ? "RELOADING" : `${state.ammo} / ${state.reserve}`}   ${state.secondary ? def.secondary : "PRIMARY"}${status}`;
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
      const def = WEAPONS[EQUIPMENT[heldEntityRef.current].variant!];
      pose.solve(
        def,
        gun,
        ctx.camera,
        ctx.direction,
        range,
        cast,
        ctx.secondsAhead,
      );
      position.copy(pose.position);
      rotation.copy(pose.rotation);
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
          autoAim: ctx.autoAim,
          whipUntil: 0,
          bob: 0,
          movementLag: new Vector3(),
          sprint: 0,
          sprinting: false,
          time: now,
        };
      }
      const gun = equipped.current!;
      const { state } = gun;
      // Trigger on the magazine seating motion. Manual and automatic
      // reloads share the same clock, and a dropped gun can't finish one.
      const seat = state.reloadUntil - 0.42 * def.reloadSeconds;
      if (state.reloadUntil && gun.time < seat && now >= seat)
        range.reloadAction(weapon, ctx.camera.position);
      gun.time = now;
      gun.autoAim = ctx.autoAim;
      if (ctx.secondaryPressed) {
        state.secondary = !state.secondary;
        gun.lock = -1;
      }
      const wasReloading = !!state.reloadUntil;
      if (ctx.reloadPressed) reloadWeapon(state, weapon, now);
      const inBay = inRange(ctx.camera.position);
      if (!ctx.autoAim || !inBay) gun.lock = -1;
      if (gun.lock >= 0) {
        const target = range.target(gun.lock, rangeTime);
        if (
          !range.canAimAt(gun.lock) ||
          !target.visible ||
          target.point
            .sub(ctx.camera.position)
            .normalize()
            .dot(ctx.camera.getWorldDirection(ray)) <= 0.35
        )
          gun.lock = -1;
      }
      // Capture CMP follow-lock by pointing the manual reticle at a target.
      if (
        inBay &&
        weapon === "cmp150" &&
        state.secondary &&
        ctx.manualAim &&
        ctx.autoAim
      ) {
        // Several distant faces can fit in the same cone. Prefer the one under the reticle.
        let best = 0.999;
        for (const i of TARGETS.keys()) {
          const target = range.target(i, rangeTime);
          if (!range.canAimAt(i) || !target.visible) continue;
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
      // Both ordinary assist and the CMP's follow mode steer the spring.
      // Neither can bypass the inertia or eliminate accumulated recoil.
      const tracked = gun.lock >= 0 ? gun.lock : ctx.targetIndex;
      ray.copy(ctx.direction);
      if (ctx.autoAim && tracked >= 0)
        leadTarget(
          def,
          range,
          tracked,
          ctx.camera.position,
          ctx.handling.trackingDelay,
          ray,
        );
      pose.applyMovement(gun, ctx, range.playerVelocity, ray, armStrength);
      const direction = recoil.advance(
        ctx.handling,
        ctx.camera.quaternion,
        ray,
        now,
        ctx.delta,
      );
      const firing = ctx.firing && (!range.run || rangeTime >= range.run.start);
      // Ease in and out on the movement clock. Keep the weapon shouldered
      // between shots, even for short taps while sprint is toggled on.
      gun.sprint = sprintProgress(gun, ctx.delta);
      gun.sprinting =
        ctx.sprinting &&
        !ctx.manualAim &&
        !firing &&
        now - state.lastShot > 0.2 &&
        now >= gun.whipUntil;
      let fired = false;
      if (state.secondary && weapon !== "cmp150") {
        advanceWeapon(state, weapon, now, false, false);
        if (
          firing &&
          ctx.firePressed &&
          now + 1e-8 >= state.nextShot &&
          !state.reloadUntil
        ) {
          gun.sprint = 0;
          state.nextShot = now + 0.6;
          if (weapon === "dragon" && state.ammo > 0) {
            const data = {
              ammo: 0,
              reserve: state.reserve,
              mine: true,
              launcher: range.myId,
              armedAt: rangeTime + 0.8,
              expires: rangeTime + 8,
              trialId: range.run?.id,
              mineId: `${ctx.id}:${rangeTime}`,
            };
            range.launchMine(data.mineId, rangeTime);
            entityGameData.current.set(ctx.id, data);
            ctx.release(
              direction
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
              direction,
              1.8,
              rangeTime,
              weapon,
              `${ctx.id}:${ctx.tick}`,
              cast,
            );
          }
        }
      } else {
        fired =
          advanceWeapon(state, weapon, now, firing, ctx.firePressed) === 1;
        if (fired) {
          // The very first round must leave the same aimed barrel we draw.
          gun.sprint = 0;
          pose.solve(
            def,
            gun,
            ctx.camera,
            direction,
            range,
            cast,
            0,
            ctx.constrain,
          );
          range.launch(
            weapon,
            `${ctx.id}:${ctx.tick}`,
            ctx.camera.position,
            pose.muzzle,
            pose.forward,
            cast,
            weapon === "falcon9"
              ? ray.set(1, 0, 0).applyQuaternion(pose.rotation)
              : undefined,
          );
          recoil.kick(
            ctx.handling,
            ctx.camera.quaternion,
            def,
            now,
            armStrength,
          );
        }
      }
      const data = entityGameData.current.get(ctx.id);
      // Replicate one epoch timestamp for both automatic and manual reloads.
      // A fresh ownership epoch cancels an interrupted reload on pickup.
      const reloadChanged =
        weapon === "cmp150" &&
        (!!state.reloadUntil !== wasReloading ||
          (!state.reloadUntil && typeof data?.reloadAt === "number"));
      if (
        reloadChanged ||
        fired ||
        data?.ammo !== state.ammo ||
        data.reserve !== state.reserve ||
        data.secondary !== state.secondary
      ) {
        const next: Record<string, unknown> = {
          ...data,
          ...(fired ? { lastFire: rangeTime } : {}),
          ammo: state.ammo,
          reserve: state.reserve,
          secondary: state.secondary,
        };
        if (reloadChanged) {
          if (state.reloadUntil) next.reloadAt = rangeTime;
          else delete next.reloadAt;
        }
        entityGameData.current.set(ctx.id, next);
      }
    },
  };
}
