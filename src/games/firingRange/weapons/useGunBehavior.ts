import { BrassMotion, releaseTicks } from "./brassMotion";
import { ownerAge } from "@/engine/networking/motion";
import { chamberIndex, roundCount } from "@/gameplay/equipment/revolver";
import { inRange } from "@/constants/range";
import { gameConfig } from "@/config";
import { ViewImpulse } from "@/engine/rendering/displayCamera";
import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Euler, MathUtils, Vector3 } from "three";
import type { EquipmentBehavior } from "@/gameplay/equipment/EquipmentBehavior";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import {
  HELD_PRESENTATION_PRIORITY,
  PHYSICS_STEP,
  VIEW_IMPULSE_PRIORITY,
} from "@/engine/physics/frameOrder";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { useRangeCast } from "@/games/firingRange/useRangeRules";
import {
  GunPose,
  ShotSpread,
  leadTarget,
  sprintProgress,
  type EquippedGun,
} from "./gunPose";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";
import { HandgunCarry, kestrelViewKick } from "./handgunMotion";
import { Recoil } from "./recoil";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";

export function useGunBehavior(armStrength?: number): EquipmentBehavior {
  const { heldEntityRef, entityGameData, ownerVersions, screens } =
    useEquipment();
  const range = useRangeSession();
  const cast = useRangeCast();
  const [motion] = useState(() => new BrassMotion());
  const release = useRef<{ id: string; tick: number } | null>(null);
  const [pose] = useState(() => new GunPose());
  const [recoil] = useState(() => new Recoil());
  const [ray] = useState(() => new Vector3());
  const [look] = useState(() => new Vector3());
  // Only the held weapon needs local timers. A new ownership epoch rebuilds
  // them from the shared ammunition, even after a drop and pickup in one frame.
  const equipped = useRef<EquippedGun | null>(null);
  const lowered = useRef(0);
  const panel = useRef<typeof screens.hovered>(null);
  const dwell = useRef(0);
  const [impulse] = useState(() => new ViewImpulse());
  const [kickRotation] = useState(() => new Euler());
  const [reduced] = useState(() =>
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)"),
  );
  const shotAge = useRef(Infinity);
  useEffect(() => () => impulse.clear(), [impulse]);
  useFrame(({ camera }) => {
    // Consume only this frame's local preview. Dropping, swapping or
    // suspending the weapon cannot leave a camera offset behind.
    const age = shotAge.current;
    shotAge.current = Infinity;
    const kick = kestrelViewKick(age, kickRotation);
    if (kick && !gameConfig.reduceCameraMotion && !reduced?.matches)
      impulse.present(camera, kick);
    else impulse.clear();
  }, VIEW_IMPULSE_PRIORITY);
  useFrame(() => {
    const hud = document.getElementById("weapon-readout");
    if (!hud) return;
    const gun = equipped.current;
    const text =
      gun && gun.id === heldEntityRef.current && !screens.hovered
        ? String(gun.state.ammo)
        : "";
    if (hud.textContent !== text) hud.textContent = text;
    if (hud.hidden !== !text) hud.hidden = !text;
  }, HELD_PRESENTATION_PRIORITY);
  return {
    preserveStateOnTransfer: true,
    aimTargetKind: "shooting-target",
    aimMagnification: (id) => (EQUIPMENT[id].variant === "dragon" ? 2 : 1),
    heldStep(camera, position, rotation) {
      const gun = equipped.current;
      if (!gun || gun.id !== heldEntityRef.current) return;
      const tick = Math.round(gun.time / PHYSICS_STEP);
      const pending = release.current;
      if (pending && tick >= pending.tick) {
        release.current = null;
        if (tick === pending.tick)
          range.releaseBrass(
            pending.id,
            position,
            rotation,
            motion.at(
              tick,
              camera,
              position,
              rotation,
              range.playerVelocity,
              "kestrel",
            ),
          );
      }
      motion.record(tick, camera, position, rotation);
    },
    hold(ctx, position, rotation) {
      const gun =
        equipped.current?.id === heldEntityRef.current &&
        equipped.current.ownerVersion ===
          (ownerVersions.current.get(heldEntityRef.current) ?? 0) &&
        equipped.current.reset === range.resetWeapon
          ? equipped.current
          : null;
      const def = WEAPONS[EQUIPMENT[heldEntityRef.current].variant!];
      range.preview(gun, ctx.secondsAhead);
      if (!ctx.delta && gun?.state.revolver)
        shotAge.current = range.previewTime - gun.state.lastShot;
      // Hover still owns input immediately. Only lower after lingering on
      // one screen outside a reload. Render previews never accumulate time.
      const hovered = gun?.state.reloadUntil ? null : screens.hovered;
      if (ctx.delta) {
        if (hovered !== panel.current) dwell.current = 0;
        panel.current = hovered;
        if (hovered) dwell.current += ctx.delta;
      }
      const rate =
        hovered && hovered === panel.current && dwell.current > 0.12
          ? 1 / 0.16
          : -1 / 0.18;
      lowered.current = MathUtils.clamp(
        lowered.current + ctx.delta * rate,
        0,
        1,
      );
      const down = MathUtils.smoothstep(
        lowered.current + (ctx.secondsAhead ?? 0) * rate,
        0,
        1,
      );
      const sight = pose.solve(
        def,
        gun,
        ctx.camera,
        ctx.direction,
        range,
        cast,
        ctx.secondsAhead,
        undefined,
        down,
      );
      position.copy(pose.position);
      rotation.copy(pose.rotation);
      return sight;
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
        lowered.current = dwell.current = 0;
        panel.current = null;
        const data = entityGameData.current.get(ctx.id);
        const fresh = freshWeapon(weapon);
        if (
          (previous?.reset ?? 0) === range.resetWeapon &&
          typeof data?.ammo === "number" &&
          Number.isInteger(data.ammo)
        ) {
          fresh.ammo = Math.max(0, Math.min(def.magazine, data.ammo));
          if (fresh.revolver) {
            fresh.revolver.head = chamberIndex(data.chamber);
            fresh.revolver.spent = roundCount(
              data.spent,
              def.magazine - fresh.ammo,
            );
          }
          // A claim rebases the last discharge to this owner's clock once.
          // Carry the cycling parts through pickup without replaying a shot.
          const age = ownerAge(rangeTime, data.lastFire);
          if (age < def.interval) {
            fresh.lastShot = now - age;
            if (fresh.revolver) fresh.nextShot = fresh.lastShot + def.interval;
          }
          fresh.bolt?.resume(
            fresh,
            data.boltPhase,
            now,
            ownerAge(rangeTime, data.boltAt),
          );
        }
        motion.reset();
        release.current = null;
        equipped.current = {
          id: ctx.id,
          ownerVersion: ownership,
          reset: range.resetWeapon,
          state: fresh,
          lock: -1,
          whipUntil: 0,
          bob: 0,
          movementLag: new Vector3(),
          spread: new ShotSpread(def, ctx.direction),
          carry: def.cant !== undefined ? new HandgunCarry() : undefined,
          sprint: 0,
          sprinting: false,
          time: now,
        };
      }
      const gun = equipped.current!;
      const { state } = gun;
      const { bolt, revolver } = state;
      const swingStart = revolver?.since;
      const priorPhaseStart = bolt?.since;
      // Trigger on the magazine seating motion. Manual and automatic
      // reloads share the same clock, and a dropped gun can't finish one.
      const seat = state.reloadUntil - 0.42 * def.reloadSeconds;
      if (
        !bolt &&
        !revolver &&
        state.reloadUntil &&
        gun.time < seat &&
        now >= seat
      )
        range.reloadAction(weapon, ctx.camera.position);
      gun.time = now;
      if (ctx.secondaryPressed && def.secondary) {
        state.secondary = !state.secondary;
        gun.lock = -1;
      }
      const wasReloading = !!state.reloadUntil;
      if (ctx.reloadPressed) reloadWeapon(state, weapon, now);
      const inBay = inRange(ctx.camera.position);
      if (!ctx.autoAim || !inBay || screens.hovered) gun.lock = -1;
      if (gun.lock >= 0 && !range.canAimAt(gun.lock)) gun.lock = -1;
      if (gun.lock >= 0) {
        const target = range.target(gun.lock, rangeTime);
        if (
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
        !screens.hovered &&
        weapon === "cmp150" &&
        state.secondary &&
        ctx.manualAim &&
        ctx.autoAim
      ) {
        // Several distant faces can fit in the same cone. Prefer the one under the reticle.
        let best = 0.999;
        for (const i of range.indices) {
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
      const requested = ctx.autoAim && tracked >= 0;
      // A captured target can break or leave the wave before this tick.
      // Fall back to the player's ray, never to the stale assisted ray.
      const player =
        requested && !ctx.manualAim
          ? ctx.camera.getWorldDirection(look)
          : ctx.direction;
      const assisted =
        requested &&
        leadTarget(
          def,
          range,
          tracked,
          ctx.camera.position,
          ctx.handling.trackingDelay,
          ray,
        );
      ctx.handling.steer(
        player,
        assisted ? ray : player,
        assisted ? tracked : ctx.autoAim && !ctx.manualAim ? -1 : undefined,
        ctx.delta,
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
      const firing =
        ctx.firing &&
        !screens.hovered &&
        (!range.run || rangeTime >= range.run.start);
      if (firing) lowered.current = 0;
      // Ease in and out on the movement clock. Keep the weapon shouldered
      // between shots, even for short taps while sprint is toggled on.
      gun.carry?.advance(
        range.playerVelocity,
        ctx.delta,
        ctx.camera.position.y,
      );
      if (!gun.carry) gun.sprint = sprintProgress(gun, ctx.delta);
      gun.sprinting =
        ctx.sprinting &&
        !ctx.manualAim &&
        !firing &&
        now - state.lastShot > (revolver ? def.interval : 0.2) &&
        now >= gun.whipUntil;
      if (gun.carry) gun.carry.sprint.goal = gun.sprinting ? 1 : 0;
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
          gun.carry?.sprint.reset();
          state.nextShot = now + 0.6;
          if (weapon === "dragon" && state.ammo > 0) {
            const data = {
              ammo: 0,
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
          advanceWeapon(
            state,
            weapon,
            now,
            firing,
            ctx.firePressed,
            revolver && ctx.firePressed ? recoil.stamina(now) : 1,
            armStrength,
          ) === 1;
        if (fired) {
          // The very first round must leave the same aimed barrel we draw.
          gun.sprint = 0;
          gun.carry?.sprint.reset();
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
            pose.shotDirection(ctx.handling.spread),
            cast,
            weapon === "falcon9"
              ? ray.set(1, 0, 0).applyQuaternion(pose.rotation)
              : undefined,
            !bolt && !revolver
              ? motion.at(
                  ctx.tick,
                  ctx.camera,
                  pose.position,
                  pose.rotation,
                  range.playerVelocity,
                  weapon,
                )
              : undefined,
          );
          const kick = recoil.kick(
            ctx.handling,
            ctx.camera.quaternion,
            def,
            now,
            armStrength,
          );
          ctx.handling.spread = gun.spread.kick(kick);
        }
      }
      const cue = bolt?.cue ?? revolver?.cue;
      if (cue === "eject") {
        // Use the current pose, since the player can turn during the cycle.
        pose.solve(
          def,
          gun,
          ctx.camera,
          direction,
          range,
          cast,
          0,
          ctx.constrain,
          MathUtils.smoothstep(lowered.current, 0, 1),
        );
        const id = range.ejectBrass(
          pose.position,
          pose.rotation,
          revolver?.ejected,
          motion.at(
            ctx.tick,
            ctx.camera,
            pose.position,
            pose.rotation,
            range.playerVelocity,
            weapon,
          ),
        );
        if (revolver) release.current = { id, tick: ctx.tick + releaseTicks };
      } else if (cue) {
        range.reloadAction(weapon, ctx.camera.position, cue);
      }
      const data = entityGameData.current.get(ctx.id);
      // Replicate one epoch timestamp for both automatic and manual reloads.
      // A fresh ownership epoch cancels an interrupted reload on pickup.
      const reloadChanged =
        (weapon === "cmp150" || weapon === "dragon") &&
        (!!state.reloadUntil !== wasReloading ||
          (!state.reloadUntil && typeof data?.reloadAt === "number"));
      if (
        (bolt &&
          (gun !== previous ||
            data?.boltPhase !== bolt.phase ||
            priorPhaseStart !== bolt.since)) ||
        (revolver &&
          (gun !== previous ||
            data?.swingPhase !== revolver.phase ||
            swingStart !== revolver.since ||
            data?.spent !== revolver.spent ||
            data?.seated !== revolver.seated)) ||
        reloadChanged ||
        fired ||
        data?.ammo !== state.ammo ||
        data.secondary !== state.secondary
      ) {
        const next: Record<string, unknown> = {
          ...data,
          ...(fired ? { lastFire: rangeTime } : {}),
          ammo: state.ammo,
          secondary: state.secondary,
        };
        if (!fired && previous && previous.reset !== range.resetWeapon)
          delete next.lastFire;
        if (bolt) {
          next.boltPhase = bolt.phase;
          next.boltAt = rangeTime - (now - bolt.since);
        }
        if (revolver) {
          next.chamber = revolver.head;
          next.spent = revolver.spent;
          next.swingPhase = revolver.phase;
          next.swingAt = rangeTime - (now - revolver.since);
          next.seated = revolver.seated;
          // Braking needs two instants. Reuse the reload start field
          // for the spin stroke and swingAt for the trigger press.
          if (revolver.phase === "brake")
            next.reloadAt = rangeTime - (now - revolver.spinStart);
          else delete next.reloadAt;
        }
        if (reloadChanged) {
          if (state.reloadUntil) next.reloadAt = rangeTime;
          else delete next.reloadAt;
        }
        entityGameData.current.set(ctx.id, next);
      }
    },
  };
}
