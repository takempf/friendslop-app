import { SWING } from "@/gameplay/equipment/revolver";
import { settle } from "@/gameplay/equipment/poseMotion";
import { Euler, MathUtils, Quaternion, Vector3, type Camera } from "three";
import { BASE_FOV } from "@/gameplay/player/fieldOfView";
import { SPRINT_SPEED } from "@/gameplay/player/playerMovement";
import { randomStream } from "@/world/summit/architecture/geometry";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { GRAVITY } from "@/constants/physics";
import type { UseContext } from "@/gameplay/equipment/EquipmentBehavior";
import {
  MAX_DISTANCE,
  type Cast,
} from "@/games/firingRange/ballistics/ballistics";
import { drahovMotion, drahovRecoil } from "./drahovMotion";
import { type HandgunCarry, handPose, handgunTravel } from "./handgunMotion";
import { kickWrist } from "./kestrelRecovery";
import { boreY } from "./gunModels";
import type { RangeSession } from "@/games/firingRange/RangeSession";
import {
  WEAPONS,
  type WeaponDefinition,
  type WeaponState,
} from "@/gameplay/equipment/weapons";

const baseScale = Math.tan((BASE_FOV * Math.PI) / 360);
const STRIDE_RATE = 11;
const SPRINT_SPREAD = 0.04;
const TURN_SPREAD = SPRINT_SPREAD / 2;
const FULL_TURN_RATE = Math.PI; // radians per second
const EXPANSION_RATE = 18;
const RECOVERY_RATE = EXPANSION_RATE / 1.5;
const SPREAD_PER_KICK = 0.006;
const MAX_RECOIL_SPREAD = SPRINT_SPREAD / 2;

function easeSpread(current: number, target: number, delta: number) {
  const rate = target < current ? RECOVERY_RATE : EXPANSION_RATE;
  const next = MathUtils.damp(current, target, rate, delta);
  return next < 0.0001 && target < 0.0001 ? 0 : next;
}

/** Movement, requested turns and recoil widen the same cone around the bore. */
export class ShotSpread {
  private readonly previousAim: Vector3;
  private readonly rest: number;
  private travel = 0;
  private turn = 0;
  private recoil = 0;

  constructor(def: WeaponDefinition, direction: Vector3) {
    this.rest = def.restSpread;
    this.previousAim = direction.clone();
  }

  private get radius() {
    return this.rest + this.travel + this.turn + this.recoil;
  }

  /** Widen the next shot's cone immediately, even when standing still. */
  kick(impulse: number) {
    this.recoil = Math.min(
      MAX_RECOIL_SPREAD,
      this.recoil + impulse * SPREAD_PER_KICK,
    );
    return this.radius;
  }

  advance(direction: Vector3, pace: number, delta: number) {
    if (delta > 0) {
      const rate = this.previousAim.angleTo(direction) / delta;
      this.previousAim.copy(direction);
      this.recoil = easeSpread(this.recoil, 0, delta);
      this.travel = easeSpread(this.travel, SPRINT_SPREAD * pace, delta);
      // Limit after smoothing so a flick captured in one tick still registers.
      this.turn = Math.min(
        TURN_SPREAD,
        easeSpread(this.turn, TURN_SPREAD * (rate / FULL_TURN_RATE), delta),
      );
    }
    return this.radius;
  }
}

export interface EquippedGun {
  id: number;
  ownerVersion: number;
  reset: number;
  state: WeaponState;
  lock: number;
  whipUntil: number;
  bob: number;
  movementLag: Vector3;
  spread: ShotSpread;
  carry?: HandgunCarry;
  sprint: number;
  sprinting: boolean;
  time: number;
}

/** Sample between ticks without advancing the transition twice. */
export function sprintProgress(gun: EquippedGun, seconds: number) {
  const duration = gun.sprinting ? 0.18 : -0.13;
  return MathUtils.clamp(gun.sprint + seconds / duration, 0, 1);
}

function pulse(t: number, center: number, width: number) {
  return 1 - MathUtils.smoothstep(Math.abs(t - center), 0, width);
}

export function recoilTravel(def: WeaponDefinition, age: number) {
  if (def === WEAPONS.b36) return drahovRecoil(age);
  if (def.cant !== undefined) return handgunTravel(def, age);
  const stroke = age < 0.16 ? age * 55 : 0;
  return (0.01 + 0.002 * def.impulse) * stroke * Math.exp(1 - stroke);
}

/** A lock may request a lead, never rotate the barrel directly. The delay
 * is the spring's tracking lag at constant angular speed. */
export function leadTarget(
  def: WeaponDefinition,
  range: RangeSession,
  index: number,
  eye: Vector3,
  delay: number,
  out: Vector3,
) {
  if (!range.canAimAt(index)) return false;
  const time = range.stepTime;
  const target = range.target(index, time);
  if (!target.visible) return false;
  const distance = eye.distanceTo(target.point) + def.hold[2] + def.muzzleZ;
  const flight = Math.max(0, distance) / def.speed;
  // The handling spring consumes this sample for a complete fixed step.
  // Use its midpoint for the lag estimate on fast lateral sweeps.
  const lead = flight + Math.max(0, delay - PHYSICS_STEP / 2);
  const point =
    range.run && range.run.mode > 0
      ? range.target(index, time + lead).point
      : target.point;
  out.subVectors(point, eye).normalize();
  return true;
}

/** The local barrel runs down -Z through (0,boreY,0). Pivot about that
 * line so a close target can be aimed at without lateral parallax. */
export class GunPose {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly muzzle = new Vector3();
  readonly forward = new Vector3();
  private readonly euler = new Euler(0, 0, 0, "YXZ");
  private readonly aim = new Vector3();
  private readonly random = randomStream(3817);

  /** Sample once per launched round, uniformly over the disc around the bore. */
  shotDirection(spread: number) {
    if (!spread) return this.forward;
    const angle = this.random() * 2 * Math.PI;
    const radius = Math.sqrt(this.random()) * spread;
    return this.aim
      .set(radius * Math.cos(angle), radius * Math.sin(angle), -1)
      .normalize()
      .applyQuaternion(this.rotation);
  }

  /** Deflect the requested ray before the handling spring, so movement,
   * tracking and recoil all settle on the same clock. */
  applyMovement(
    gun: EquippedGun,
    { camera, direction, handling, delta }: UseContext,
    velocity: Vector3,
    goal: Vector3,
    armStrength = 1,
  ) {
    const { x, z } = velocity;
    const speed = Math.hypot(x, z);
    const delay = handling.trackingDelay;
    // Use actual travel so pushing into a wall doesn't widen the ring.
    const pace = Math.min(1, speed / SPRINT_SPEED);
    handling.spread = gun.spread.advance(direction, pace, delta);
    if (delta <= 0) return;
    // Ease the grip bob too, including the last step when stopping.
    if (!gun.carry)
      gun.bob = MathUtils.damp(gun.bob, speed * 0.0012, 2 / delay, delta);
    const lag = gun.movementLag;
    if (!speed && lag.lengthSq() < 1e-10) {
      lag.setScalar(0);
      return;
    }

    // Resolve movement on the ground plane. Ignore cosmetic camera lean
    // and keep the same response when looking up or down.
    const view = this.euler.setFromQuaternion(camera.quaternion);
    view.z = 0;
    const sin = Math.sin(view.y);
    const cos = Math.cos(view.y);
    const strafe = x * cos - z * sin;
    const back = x * sin + z * cos;
    const stride = gun.time * STRIDE_RATE;
    // The muzzle trails a strafe and dips into forward movement. Add a
    // smaller sway and two footfalls in phase with the carried weapon.
    const offset = this.aim.set(
      -strafe + 0.16 * speed * Math.sin(stride),
      0.6 * back - 0.12 * speed * Math.cos(2 * stride),
      0,
    );
    // Keep the first step responsive. Sustained movement adds a second
    // offset, up to double the deflection at a sprint. Only this part
    // lingers when slowing down, leaving turns and recoil unchanged.
    const decay = Math.exp(-delta / (0.04 + 0.4 * delay));
    lag.multiplyScalar(decay).addScaledVector(offset, (1 - decay) * pace);
    offset.add(lag).applyEuler(view);
    const scale = (0.08 * delay) / Math.sqrt(Math.max(0.25, armStrength));
    goal.addScaledVector(offset, scale).normalize();
  }

  solve(
    def: WeaponDefinition,
    gun: EquippedGun | null,
    view: Camera,
    ray: Vector3,
    range: RangeSession,
    cast: Cast,
    secondsAhead = 0,
    constrain?: (position: Vector3, rotation: Quaternion) => void,
    down = 0,
  ) {
    const state = gun?.state;
    const now = (gun?.time ?? 0) + secondsAhead;
    const swing = gun ? Math.max(0, gun.whipUntil - now) / 0.35 : 0;
    const stride = now * STRIDE_RATE;
    const sway = Math.sin(stride);
    const bob = sway * (gun?.bob ?? 0);
    const matrix = view.projectionMatrix.elements;
    const width = Math.min(1, 0.78 / (matrix[0] * baseScale));
    const height = 1 / (matrix[5] * baseScale);
    const { hold, boreY: axisY = boreY } = def;
    // At full travel the B-36's knob reaches 6 cm right of the bore,
    // about 22 cm from the eye. Leave room for it on narrow screens.
    const handgun = def.cant !== undefined;
    const b36 = def === WEAPONS.b36;
    const restX = b36
      ? MathUtils.clamp(0.22 / matrix[0] - 0.06, 0, hold[0])
      : hold[0] * width;
    // Keep the grip below the crop at wide FOV and leave a strip of
    // stock below the bolt. Measure all carries at the same bore pivot.
    const portrait = handgun ? 1 - MathUtils.smoothstep(width, 0.38, 0.8) : 0;
    const restY = handgun
      ? (hold[1] + axisY + 0.011 * portrait) * height -
        (def === WEAPONS.kestrel ? 0.049 : 0.036) * Math.max(0, height - 1)
      : hold[1] * MathUtils.lerp(1, height, b36 ? 0.75 : 0.5) + axisY;
    // Time the rifle strokes separately from the work between them. A
    // B-36 top-off can take several rounds or finish early on a trigger press.
    const remaining = state?.reloadUntil ? state.reloadUntil - now : 0;
    const action = state?.bolt ?? state?.revolver;
    const elapsed = action
      ? now - action.reloadAt
      : def.reloadSeconds - remaining;
    const t = remaining > 0 ? elapsed / def.reloadSeconds : 0;
    const rifleReload = remaining > 0 && (def === WEAPONS.dragon || b36);
    const reload = handgun
      ? state?.revolver
        ? settle(elapsed, 0, 0.204) *
          settle(remaining, 0, SWING.close - SWING.latch)
        : settle(elapsed, 0, 0.235) * settle(remaining, 0, 0.245)
      : rifleReload
        ? MathUtils.smoothstep(elapsed, 0, 0.18) *
          MathUtils.smootherstep(remaining, 0.035, 0.275)
        : MathUtils.smoothstep(t, 0, 0.19) *
          (1 - MathUtils.smoothstep(t, 0.77, 1));
    const running = gun?.carry
      ? gun.carry.sprint.sample(secondsAhead)
      : gun
        ? MathUtils.smoothstep(sprintProgress(gun, secondsAhead), 0, 1)
        : 0;
    const sprint = running * (1 - reload);
    const ready = 1 - reload - sprint;
    const pivot = this.position.set(
      restX * ready,
      (restY + (handgun ? 0 : bob)) * ready,
      hold[2],
    );
    // Start every reload below the ready hold at the same reach. Longer
    // barrels need more room to turn. Keep the drop even at tight zoom.
    if (reload) {
      let low = restY - MathUtils.clamp(0.022 * height, 0.016, 0.022);
      if (!handgun) {
        const clearance = b36 ? 0.071 : Math.min(0.126, -def.muzzleZ * 0.3);
        low = Math.min(low, (hold[1] - clearance) * height);
      }
      pivot.y += low * reload;
    }
    const angles = this.euler.set(0, 0, 0);
    // A slight cant keeps the handle on the far side visible from the hip.
    if (b36) angles.z = 0.24 * ready;
    if (handgun) {
      handPose(
        pivot,
        angles,
        def,
        gun,
        now,
        restY,
        portrait,
        stride,
        width,
        height,
        sprint,
        reload,
        elapsed,
        remaining,
      );
    } else if (sprint) {
      // One side-to-side swing and two footfalls per stride. Let the muzzle
      // follow the grip a little late instead of translating the whole model.
      const bounce = -Math.cos(2 * stride);
      pivot.x += hold[0] * width * (0.78 + 0.12 * sway) * sprint;
      pivot.y +=
        (hold[1] * (1 - 0.075 * bounce) + def.muzzleZ * 0.15) * height * sprint;
      angles.x = (-0.16 + 0.028 * Math.sin(2 * stride)) * height * sprint;
      angles.y = (0.42 - 0.04 * Math.sin(stride - 0.6)) * width * sprint;
      angles.z = (0.2 + 0.05 * sway) * sprint;
    }
    if (rifleReload) {
      // Follow the machine pistol's low carry. The wrist trails the grip
      // and the sights rise just past their mark before settling.
      const wrist =
        MathUtils.smoothstep(elapsed, 0.02, 0.19) *
        MathUtils.smoothstep(remaining, 0.045, 0.24);
      angles.x += 0.012 * height * pulse(remaining, 0.055, 0.055);
      pivot.x += hold[0] * width * 0.8 * reload;
      if (state?.bolt) {
        // Reach forward to bring the open action into view for loading.
        pivot.z -= 0.08 * reload;
        // A loose round needs less headroom than the tall strip. Keep
        // the loading port in sight through each dip of a top-off.
        const singles = state.bolt.phase !== "clip" && state.ammo > 0;
        if (!singles) pivot.y -= 0.086 * height * reload;
        angles.x -= Math.atan(0.242 * height) * wrist;
        angles.y += 0.2 * width * reload;
        angles.z += (singles ? 0.16 : -0.12) * wrist;
      } else {
        // Angle the Dragon farther across the lower edge, with a short tug
        // on release and a firmer upward tap as the new magazine seats.
        const tug = pulse(t, 0.25, 0.105);
        const seat = pulse(t, 0.58, 0.09);
        const lift = -tug + 1.35 * seat - 0.5 * pulse(t, 0.68, 0.075);
        pivot.y += 0.015 * lift * height * reload;
        angles.x += (-Math.atan(0.235 * height) + 0.02 * height * lift) * wrist;
        angles.y += (0.245 + 0.03 * seat) * width * reload;
        angles.z -= (0.34 + 0.05 * tug + 0.04 * seat) * wrist;
      }
    } else if (!handgun && reload) {
      // A tug down, a firmer push up and a short settling motion.
      const tug = -pulse(t, 0.29, 0.08) + 0.6 * pulse(t, 0.38, 0.07);
      const seat = pulse(t, 0.58, 0.07) - 0.6 * pulse(t, 0.67, 0.06);
      const lift = tug + 1.35 * seat;
      pivot.x += hold[0] * width * (0.8 + 0.04 * tug) * reload;
      pivot.y -= hold[1] * 0.07 * lift * height * reload;
      angles.x += (-0.28 + 0.026 * lift) * height * reload;
      angles.y += (0.2 + 0.035 * seat) * width * reload;
      angles.z += (-0.37 + 0.05 * tug - 0.045 * seat) * reload;
    }
    const age = now - (state?.lastShot ?? -Infinity);
    if (state?.bolt)
      drahovMotion(pivot, angles, state.bolt, now, age, width, height, reload);
    if (reload) {
      // Limit the draw towards the face. Reaching forward (especially
      // with a clip) mustn't raise the hand in projection either.
      pivot.z = Math.min(pivot.z, 0.84 * hold[2]);
      // Fade the limit with the carry so it doesn't cut off walk bob.
      const ceiling = restY * Math.max(1, pivot.z / hold[2]);
      pivot.y += Math.min(0, ceiling - pivot.y) * reload;
    }
    pivot.z -= Math.sin(swing * Math.PI) * 0.35;
    if (down) {
      // Tuck the grip towards the hip and cant the muzzle down, keeping
      // long barrels clear of the counter and the bottom row of controls.
      pivot.x = MathUtils.lerp(pivot.x, 0.17 * width, down);
      pivot.y = MathUtils.lerp(pivot.y, -0.32 * height, down);
      pivot.z = MathUtils.lerp(pivot.z, -0.3, down);
    }
    pivot.applyQuaternion(view.quaternion).add(view.position);

    // A reload can start on the very next tick after a shot. Hand over
    // the remaining kick continuously as the hand takes the loading pose.
    const setback = recoilTravel(def, age) * (1 - reload);
    let zero = 0;
    if (ready > 0 && down < 1) {
      // Zero the bore for parallax and drop at the handled ray's depth.
      const eye = view.position;
      const wall = cast(eye, ray, MAX_DISTANCE) ?? MAX_DISTANCE;
      // A fast face can move beyond its radius during flight. Check the
      // led ray at arrival so the bore still zeros at the face's depth.
      const hit = range.trace(eye, ray, wall, range.stepTime, 1 / def.speed);
      zero = Math.max(hit?.distance ?? wall, -def.muzzleZ - hold[2] + 0.15);
      const aim = this.aim.copy(eye).addScaledVector(ray, zero);
      const flight =
        Math.max(0, pivot.distanceTo(aim) + def.muzzleZ + setback) / def.speed;
      aim.y -= 0.5 * GRAVITY * flight * flight;
      const local = aim
        .sub(pivot)
        .normalize()
        .applyQuaternion(this.rotation.copy(view.quaternion).invert());
      angles.x += Math.asin(MathUtils.clamp(local.y, -1, 1)) * ready;
      angles.y += Math.atan2(-local.x, -local.z) * ready;
    }
    const stroke = state?.revolver?.stroke;
    const recovering = stroke && age < stroke.duration;
    if (recovering) {
      // Preserve the last arc through ignition, including its correction
      // and velocity, then let the new hand movement take over.
      const previous = state?.revolver?.previousStroke;
      if (previous)
        kickWrist(
          pivot,
          angles,
          view.quaternion,
          now,
          previous,
          this.aim,
          (1 - reload) * (1 - MathUtils.smoothstep(age, 0, 0.12)),
        );
      kickWrist(
        pivot,
        angles,
        view.quaternion,
        now,
        stroke,
        this.aim,
        1 - reload,
      );
    }
    if (down) {
      angles.x = MathUtils.lerp(angles.x, -0.64, down);
      angles.y = MathUtils.lerp(angles.y, 0.36, down);
      angles.z = MathUtils.lerp(angles.z, 0.18, down);
    }
    this.rotation.setFromEuler(angles).premultiply(view.quaternion);
    this.forward.set(0, 0, -1).applyQuaternion(this.rotation);
    this.position
      .addScaledVector(this.forward, -setback)
      .sub(this.aim.set(0, axisY, 0).applyQuaternion(this.rotation));
    constrain?.(this.position, this.rotation);
    this.muzzle
      .set(0, axisY, def.muzzleZ)
      .applyQuaternion(this.rotation)
      .add(this.position);

    // Project the centre of the launched cone back to the eye at the
    // zeroing depth. Keep this out of the spring and the next input sample.
    if (recovering && zero && !remaining && sprint < 0.001 && !down) {
      const sight = this.aim.subVectors(this.muzzle, view.position);
      const travel = (zero - sight.dot(ray)) / this.forward.dot(ray);
      sight.addScaledVector(this.forward, travel);
      sight.y += 0.5 * GRAVITY * (travel / def.speed) ** 2;
      return sight.normalize();
    }
  }
}
