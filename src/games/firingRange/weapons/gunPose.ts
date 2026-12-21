import { Euler, MathUtils, Quaternion, Vector3, type Camera } from "three";
import { BASE_FOV } from "@/gameplay/player/fieldOfView";
import { SPRINT_SPEED } from "@/gameplay/player/playerMovement";
import { GRAVITY } from "@/constants/physics";
import type { UseContext } from "@/gameplay/equipment/EquipmentBehavior";
import {
  MAX_DISTANCE,
  type Cast,
} from "@/games/firingRange/ballistics/ballistics";
import { boreY } from "./gunModels";
import type { RangeSession } from "@/games/firingRange/RangeSession";
import type {
  WeaponDefinition,
  WeaponState,
} from "@/gameplay/equipment/weapons";

const baseScale = Math.tan((BASE_FOV * Math.PI) / 360);
const STRIDE_RATE = 11;

export interface EquippedGun {
  id: number;
  ownerVersion: number;
  reset: number;
  state: WeaponState;
  lock: number;
  autoAim: boolean;
  whipUntil: number;
  bob: number;
  movementLag: Vector3;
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
  const time = range.stepTime;
  const target = range.target(index, time);
  if (!target.visible) return out;
  const distance = eye.distanceTo(target.point) + def.hold[2] + def.muzzleZ;
  const flight = Math.max(0, distance) / def.speed;
  const point =
    range.run && range.run.lane > 0
      ? range.target(index, time + flight + delay).point
      : target.point;
  return out.subVectors(point, eye).normalize();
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

  /** Deflect the requested ray before the handling spring, so movement,
   * tracking and recoil all settle on the same clock. */
  applyMovement(
    gun: EquippedGun,
    { camera, handling, delta }: UseContext,
    velocity: Vector3,
    goal: Vector3,
    armStrength = 1,
  ) {
    if (delta <= 0) return;
    const { x, z } = velocity;
    const speed = Math.hypot(x, z);
    const delay = handling.trackingDelay;
    // Ease the grip bob too, including the last step when stopping.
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
    const pace = Math.min(1, speed / SPRINT_SPEED);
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
    const { hold } = def;
    // Blend camera-space holds. Lower longer barrels farther to keep the
    // sights near the bottom of the view. A reload can blend into either stance.
    const t = state?.reloadUntil
      ? 1 - (state.reloadUntil - now) / def.reloadSeconds
      : 0;
    const reload =
      MathUtils.smoothstep(t, 0, 0.19) * (1 - MathUtils.smoothstep(t, 0.77, 1));
    const sprint = gun
      ? MathUtils.smoothstep(sprintProgress(gun, secondsAhead), 0, 1) *
        (1 - reload)
      : 0;
    const ready = 1 - reload - sprint;
    const pivot = this.position.set(
      hold[0] * width * ready,
      ((hold[1] * (1 + height)) / 2 + bob + boreY) * ready,
      hold[2] - Math.sin(swing * Math.PI) * 0.35,
    );
    const angles = this.euler.set(0, 0, 0);
    if (sprint) {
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
    if (reload) {
      // A tug down, a firmer push up and a short settling motion.
      const tug = -pulse(t, 0.29, 0.08) + 0.6 * pulse(t, 0.38, 0.07);
      const seat = pulse(t, 0.58, 0.07) - 0.6 * pulse(t, 0.67, 0.06);
      const lift = tug + 1.35 * seat;
      pivot.x += hold[0] * width * (0.8 + 0.04 * tug) * reload;
      pivot.y +=
        (hold[1] * (1 - 0.07 * lift) + def.muzzleZ * 0.3) * height * reload;
      angles.x += (-0.28 + 0.026 * lift) * height * reload;
      angles.y += (0.2 + 0.035 * seat) * width * reload;
      angles.z += (-0.37 + 0.05 * tug - 0.045 * seat) * reload;
    }
    pivot.applyQuaternion(view.quaternion).add(view.position);

    const age = now - (state?.lastShot ?? -Infinity);
    const setback = recoilTravel(def, age);
    if (ready > 0) {
      // Zero the bore for parallax and drop at the handled ray's depth.
      const eye = view.position;
      const wall = cast(eye, ray, MAX_DISTANCE) ?? MAX_DISTANCE;
      const hit = range.trace(eye, ray, wall, range.stepTime);
      const aim = this.aim
        .copy(eye)
        .addScaledVector(
          ray,
          Math.max(hit?.distance ?? wall, -def.muzzleZ - hold[2] + 0.15),
        );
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
    this.rotation.setFromEuler(angles).premultiply(view.quaternion);
    this.forward.set(0, 0, -1).applyQuaternion(this.rotation);
    this.position
      .addScaledVector(this.forward, -setback)
      .sub(this.aim.set(0, boreY, 0).applyQuaternion(this.rotation));
    constrain?.(this.position, this.rotation);
    this.muzzle
      .set(0, boreY, def.muzzleZ)
      .applyQuaternion(this.rotation)
      .add(this.position);
  }
}
