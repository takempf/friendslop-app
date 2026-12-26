import { settle, tap } from "@/gameplay/equipment/poseMotion";
import { MathUtils, type Euler, type Vector3 } from "three";
import { SWING } from "@/gameplay/equipment/revolver";
import { WEAPONS, type WeaponDefinition } from "@/gameplay/equipment/weapons";
import type { EquippedGun } from "./gunPose";

// Exact critically damped step. Changing the goal leaves both position and
// velocity intact. Sampling between physics steps never advances the spring.
class CarrySpring {
  goal = 0;
  private x = 0;
  private v = 0;
  private readonly rate: number;
  constructor(rate: number) {
    this.rate = rate;
  }
  reset() {
    this.x = this.v = this.goal = 0;
  }
  sample(dt: number) {
    const d = this.x - this.goal;
    return (
      this.goal +
      (d + (this.v + this.rate * d) * dt) * Math.exp(-this.rate * dt)
    );
  }
  advance(dt: number) {
    const x = this.sample(dt);
    this.v =
      (this.v - this.rate * dt * (this.v + this.rate * (this.x - this.goal))) *
      Math.exp(-this.rate * dt);
    this.x = x;
  }
}

export class HandgunCarry {
  readonly sprint = new CarrySpring(36);
  readonly stride = new CarrySpring(32);
  readonly lift = new CarrySpring(28);
  readonly catchUp = new CarrySpring(52);
  private eyeY?: number;
  advance(velocity: Vector3, dt: number, eyeY: number) {
    if (dt <= 0) return;
    // Eye travel includes crouch, which leaves the physics body in place.
    const speed = (eyeY - (this.eyeY ?? eyeY)) / dt;
    this.eyeY = eyeY;
    this.stride.goal = Math.min(8, Math.hypot(velocity.x, velocity.z));
    this.lift.goal = this.catchUp.goal =
      Math.abs(speed) > 16 ? 0 : MathUtils.clamp(speed, -6, 6);
    this.sprint.advance(dt);
    this.stride.advance(dt);
    this.lift.advance(dt);
    this.catchUp.advance(dt);
  }
}

export function handgunTravel(def: WeaponDefinition, age: number) {
  if (age <= 0 || age >= 0.32) return 0;
  if (def === WEAPONS.falcon9) return 0.0135 * tap(age, 0, 0.016, 0.119);
  return (
    0.031 * tap(age, 0, 0.011, 0.149) - 0.002 * tap(age, 0.149, 0.23, 0.32)
  );
}

// Render-only angular impulse, sampled on the same clock as the wrist.
export function kestrelViewKick(age: number, rotation: Euler) {
  if (age <= 0.004 || age >= 0.19) return null;
  const hit =
    settle(age, 0.004, 0.018) * (1 - MathUtils.smoothstep(age, 0.018, 0.19));
  return rotation.set(0.024 * hit, 0, -0.005 * hit, "YXZ");
}

// The hand still has weight behind the round when the next action starts.
function pushRound(t: number) {
  return tap(t, SWING.seat - 0.092, SWING.seat + 0.012, SWING.insert + 0.105);
}

export function handPose(
  pivot: Vector3,
  angles: Euler,
  def: WeaponDefinition,
  gun: EquippedGun | null,
  now: number,
  boreY: number,
  phase: number,
  width: number,
  height: number,
  sprint: number,
  reload: number,
  elapsed: number,
  remaining: number,
) {
  const { hold } = def;
  const ready = 1 - sprint - reload;
  const carry = gun?.carry;
  const dt = now - (gun?.time ?? now);
  const step = carry?.stride.sample(dt) ?? 0;
  const lift = carry?.lift.sample(dt) ?? 0;
  const catchUp = carry?.catchUp.sample(dt) ?? 0;
  const bounce =
    0.0011 *
    step *
    (Math.sin(phase - 0.31) - 0.27 * Math.cos(2 * phase - 0.45));
  // The faster response to eye velocity leads the slower one. When the
  // feet hit the floor the grip dips briefly, then returns to its mark.
  const lag = 0.0022 * lift - 0.004 * catchUp;
  // Keep the bottom of the grip below the crop even at wide vertical FOV.
  const y =
    (hold[1] + boreY) * height -
    (def === WEAPONS.kestrel ? 0.049 : 0.036) * Math.max(0, height - 1);
  // Make room for the touch controls by moving the hand, keeping
  // the wrist at its authored angle regardless of the viewport.
  const portrait = 1 - MathUtils.smoothstep(width, 0.38, 0.8);
  // Leave enough parallax to see into the Kestrel's left window.
  // The Raven can bring its slide farther inside the button column.
  const inward = (def === WEAPONS.kestrel ? 0.16 : 0.44) * portrait;
  pivot.x =
    (hold[0] * (1 - inward) + 0.00085 * step * Math.cos(phase - 0.42)) *
    width *
    ready;
  pivot.y = (y + 0.011 * height * portrait + bounce + lag) * ready;
  angles.z =
    (MathUtils.degToRad(def.cant ?? 0) +
      0.0028 * step * Math.sin(phase - 0.74)) *
    ready;
  if (sprint) {
    pivot.x +=
      (0.106 - 0.045 * portrait + 0.017 * Math.sin(phase)) * width * sprint;
    pivot.y += (y - 0.024 * height + bounce * 1.65 + lag) * sprint;
    pivot.z += 0.027 * sprint;
    angles.x = (-0.115 + 0.024 * Math.sin(2 * phase - 0.4)) * height * sprint;
    angles.y = (0.38 - 0.045 * Math.sin(phase - 0.6)) * width * sprint;
    angles.z += (0.19 + 0.055 * Math.sin(phase - 0.85)) * sprint;
  }
  if (!reload) return;
  const r = gun?.state.revolver;
  const wrist = r
    ? settle(elapsed, 0.019, 0.217) *
      settle(remaining, 0, SWING.close - SWING.latch)
    : settle(elapsed, 0.026, 0.254) * settle(remaining, 0.015, 0.21);
  if (r) {
    const t = now - r.since;
    // Carry the hand through phase boundaries. A trigger interrupt can
    // shorten the queue, so never phase this motion by the total duration.
    const draw = tap(elapsed, 0, 0.216, SWING.open + 0.19);
    const open = r.phase === "open";
    const flick = open ? tap(t, 0.04, 0.168, 0.417) : 0;
    const eject = open ? tap(t, 0.256, SWING.eject, SWING.open) : 0;
    const loading = r.phase === "loader";
    const single = r.phase === "single";
    const push = loading ? SWING.release : SWING.seat;
    const brace = loading || single ? tap(t, 0, 0.48 * push, push) : 0;
    const reach = loading || single ? tap(t, 0, 0.28 * push, 0.89 * push) : 0;
    const seat = loading
      ? 1.42 * tap(t, 0.414, SWING.release + 0.012, 0.814) -
        0.58 * tap(t, 0.649, 0.751, SWING.loader)
      : (single ? pushRound(t) : 0) +
        (r.previous === "single" ? pushRound(t + SWING.insert) : 0);
    const closing = r.phase === "close";
    // Wind out, then roll the frame under the lagging drum. Hold the
    // loading angle until contact so the latch reads before the lift.
    const gather = closing ? tap(t, 0, 0.083, 0.206) : 0;
    const snap = closing
      ? MathUtils.smoothstep(t, 0.083, SWING.latch - 0.01)
      : 0;
    const catchFrame = closing
      ? tap(t, SWING.latch, SWING.latch + 0.019, SWING.latch + 0.094)
      : 0;
    const follow = closing ? tap(remaining, 0, 0.038, 0.115) : 0;
    pivot.x +=
      (0.067 -
        0.014 * flick +
        0.004 * reach +
        0.01 * gather -
        0.019 * snap +
        0.007 * catchFrame) *
      width *
      reload;
    pivot.y +=
      (-0.069 * height +
        0.016 * Math.max(0, 1 - height) +
        0.01 * eject +
        0.004 * brace -
        0.005 * seat -
        0.009 * gather +
        0.011 * snap -
        0.005 * catchFrame) *
        reload +
      0.007 * follow;
    pivot.z +=
      (-0.256 -
        hold[2] +
        0.014 * eject +
        0.004 * draw +
        0.004 * reach -
        0.008 * seat -
        0.006 * snap) *
      reload;
    angles.x +=
      (-0.346 * Math.min(height, 1.25) +
        0.21 * eject +
        0.083 * flick +
        0.031 * brace -
        0.038 * seat +
        0.068 * snap -
        0.034 * gather -
        0.035 * catchFrame) *
        wrist +
      0.038 * follow;
    angles.y +=
      (0.309 + 0.054 * flick + 0.026 * draw - 0.018 * seat) * width * wrist;
    angles.z +=
      (-0.58 -
        0.137 * flick +
        0.062 * eject -
        0.041 * reach +
        0.047 * seat +
        0.409 * snap -
        0.173 * gather -
        0.055 * catchFrame) *
        wrist +
      0.035 * follow;
  } else {
    const t = elapsed / def.reloadSeconds;
    const tug = -tap(t, 0.17, 0.274, 0.43) + 0.32 * tap(t, 0.33, 0.39, 0.5);
    const seat = tap(t, 0.49, 0.58, 0.74) - 0.36 * tap(t, 0.64, 0.69, 0.81);
    const lift = tug + 1.35 * seat;
    pivot.x += (0.092 - 0.064 * portrait + 0.008 * tug) * width * reload;
    pivot.y +=
      (y + (0.048 * portrait - 0.022) * height + 0.016 * lift) * reload;
    pivot.z += (-0.336 - hold[2] - 0.009 * seat) * reload;
    angles.x += (-0.12 + 0.046 * lift) * wrist;
    angles.y += (0.72 + 0.044 * seat) * width * wrist;
    angles.z += (-0.32 + 0.065 * tug - 0.061 * seat) * wrist;
  }
}
