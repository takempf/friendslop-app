import { settle, tap } from "@/gameplay/equipment/poseMotion";
import { MathUtils, type Euler, type Vector3 } from "three";
import { SWING as S } from "@/gameplay/equipment/revolver";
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

export function handPose(
  pivot: Vector3,
  angles: Euler,
  def: WeaponDefinition,
  gun: EquippedGun | null,
  now: number,
  restY: number,
  portrait: number,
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
  // Leave enough parallax to see into the Kestrel's left window.
  // The Raven can bring its slide farther inside the button column.
  const inward = (def === WEAPONS.kestrel ? 0.16 : 0.44) * portrait;
  pivot.x =
    (hold[0] * (1 - inward) + 0.00085 * step * Math.cos(phase - 0.42)) *
    width *
    ready;
  pivot.y += (bounce + lag) * ready;
  angles.z =
    (MathUtils.degToRad(def.cant ?? 0) +
      0.0028 * step * Math.sin(phase - 0.74)) *
    ready;
  if (sprint) {
    pivot.x +=
      (0.106 - 0.045 * portrait + 0.017 * Math.sin(phase)) * width * sprint;
    pivot.y +=
      (restY - (0.024 + 0.011 * portrait) * height + bounce * 1.65 + lag) *
      sprint;
    pivot.z += 0.027 * sprint;
    angles.x = (-0.115 + 0.024 * Math.sin(2 * phase - 0.4)) * height * sprint;
    angles.y = (0.38 - 0.045 * Math.sin(phase - 0.6)) * width * sprint;
    angles.z += (0.19 + 0.055 * Math.sin(phase - 0.85)) * sprint;
  }
  if (!reload) return;
  const r = gun?.state.revolver;
  const wrist = r
    ? settle(elapsed, S.wrist, S.lowered) * settle(remaining, 0, S.raise)
    : settle(elapsed, 0.026, 0.254) * settle(remaining, 0.015, 0.21);
  if (r) {
    const t = now - r.since;
    const { phase } = r;
    // Pull left, reverse the wrist, then take the crane's weight.
    const opening = phase === "open";
    const wind = opening ? tap(t, S.drop, S.wind, S.throw) : 0;
    const pop = opening ? tap(t, S.wind, S.throw, S.open) : 0;
    const bump = opening ? tap(t, S.pop, S.rebound, S.open) : 0;
    const draw = opening ? tap(t, 0, S.drop, S.open) : 0;

    const extracting = phase === "eject";
    const dip = extracting ? tap(t, 0, S.dip, S.punch) : 0;
    const eject = extracting ? tap(t, S.dip, S.punch, S.extraction) : 0;
    const punch = extracting ? tap(t, S.punch, S.eject, S.spring) : 0;

    // Count the same chamber on both sides of the ammunition transfer.
    const single = phase === "single",
      loader = phase === "loader";
    const variation = single
      ? Math.sin((r.head + gun.state.ammo - Number(r.seated)) * 2.4)
      : 0;
    const reach = single
      ? tap(t, 0, S.reach, S.push)
      : loader
        ? tap(t, 0, S.present, S.drive)
        : 0;
    const brace = single
      ? tap(t, S.reach, S.line, S.seat)
      : loader
        ? tap(t, S.present, S.aligned, S.home)
        : 0;
    const seat = single
      ? (1 + 0.16 * variation) * tap(t, S.push, S.seat, S.insert)
      : loader
        ? 1.4 * tap(t, S.drive, S.home, S.release)
        : 0;
    const index = single ? tap(t, S.index, S.detent, S.insert) : 0;
    const twist = loader ? tap(t, S.twist, S.release, S.clear) : 0;
    const pull = loader ? tap(t, S.pull, S.clear, S.loader) : 0;

    const closing = phase === "close";
    const gather = closing ? tap(t, 0, S.gather, S.snap) : 0;
    const snap = closing
      ? MathUtils.smoothstep(t, S.gather, S.snap)
      : Number(phase === "spin" || phase === "brake" || phase === "raise");
    const catchFrame = closing ? tap(t, S.latch, S.jolt, S.close) : 0;
    const braking = phase === "brake";
    const spinning =
      phase === "spin" || (braking && r.since - r.spinStart > S.flick + 1e-6);
    const spin = braking ? now - r.spinStart : t;
    const cock = spinning || braking ? tap(spin, 0, S.flick, S.launch) : 0;
    // The wrist checks its motion well before the free-running drum stops.
    const flick = spinning ? tap(spin, S.flick, S.launch, S.clicks[2]) : 0;
    const coast = spinning ? tap(spin, S.launch, S.clicks[2], S.spin) : 0;
    const catchSpin = spinning
      ? tap(spin, S.clicks[4], S.clicks[5], S.spin)
      : 0;
    const follow = tap(remaining, 0, S.follow, S.raise);

    // Present the open face low between the stick and the action buttons.
    const shift =
      -0.029 * wind +
      0.031 * pop -
      0.008 * bump +
      (0.004 + 0.003 * variation) * reach -
      0.005 * twist +
      0.01 * gather -
      0.019 * snap +
      0.007 * catchFrame +
      0.014 * cock -
      0.022 * flick -
      0.007 * coast +
      0.002 * catchSpin;
    pivot.x +=
      (0.034 - 0.04 * Math.max(0, height - 1) + (0.019 + shift) * width) *
      reload;
    pivot.y +=
      (-0.005 * draw -
        0.004 * wind +
        0.006 * pop -
        0.004 * dip +
        0.009 * eject -
        0.005 * punch +
        0.004 * brace -
        0.005 * seat +
        0.003 * pull -
        0.009 * gather +
        0.011 * snap -
        0.005 * catchFrame -
        0.006 * cock +
        0.003 * flick +
        0.004 * follow) *
      Math.min(height, 1) *
      reload;
    pivot.z +=
      (0.004 * draw +
        0.01 * eject -
        0.009 * punch +
        0.004 * reach -
        0.008 * seat +
        0.006 * pull -
        0.006 * snap) *
      reload;
    angles.x +=
      (-Math.atan(0.39 * height) +
        0.064 * pop -
        0.04 * dip +
        0.21 * Math.min(height, 1) * eject +
        0.05 * punch +
        0.031 * brace -
        0.038 * seat +
        0.018 * pull +
        0.068 * snap -
        0.034 * gather -
        0.035 * catchFrame +
        0.048 * flick +
        0.014 * coast -
        0.009 * catchSpin) *
        wrist +
      0.038 * follow;
    angles.y +=
      (0.17 +
        (0.16 +
          0.026 * draw +
          0.09 * wind -
          0.076 * pop -
          0.018 * seat +
          0.022 * variation * reach +
          0.096 * flick +
          0.065 * coast) *
          width) *
      wrist;
    angles.z +=
      (-0.78 -
        0.23 * wind +
        0.22 * pop -
        0.059 * bump +
        0.062 * eject -
        (0.041 + 0.018 * variation) * reach +
        0.047 * seat +
        (0.035 + 0.013 * variation) * index -
        0.108 * twist +
        0.04 * pull +
        0.609 * snap -
        0.173 * gather -
        0.055 * catchFrame -
        0.12 * cock +
        0.205 * flick +
        0.047 * coast -
        0.016 * catchSpin) *
        wrist +
      0.035 * follow;
  } else {
    const t = elapsed / def.reloadSeconds;
    const tug = -tap(t, 0.17, 0.274, 0.43) + 0.32 * tap(t, 0.33, 0.39, 0.5);
    const seat = tap(t, 0.49, 0.58, 0.74) - 0.36 * tap(t, 0.64, 0.69, 0.81);
    const lift = tug + 1.35 * seat;
    pivot.x += (0.092 - 0.064 * portrait + 0.008 * tug) * width * reload;
    pivot.y += 0.016 * Math.min(height, 1) * lift * reload;
    pivot.z += (0.062 * (1 - portrait) - 0.009 * seat) * reload;
    angles.x += (-0.12 + 0.046 * lift) * wrist;
    angles.y += (0.72 + 0.044 * seat) * width * wrist;
    angles.z += (-0.32 + 0.065 * tug - 0.061 * seat) * wrist;
  }
}
