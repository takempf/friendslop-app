import { Quaternion, Vector3, type Camera } from "three";
import { GRAVITY } from "@/constants/physics";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import { boreY, ejectionTime, slideTravel } from "./gunModels";
import { handgunTravel } from "./handgunMotion";

// Local offsets from the held origin. The Raven's port rides the slide
// to its rear stop 16 ms after ignition.
export function portOffset(weapon: WeaponId, out: Vector3) {
  switch (weapon) {
    case "kestrel":
      return out.setScalar(0);
    case "b36":
      return out.set(0.009, 0.035, -0.14);
    case "falcon9":
      return out.set(
        0.011,
        boreY + 0.005,
        -0.029 +
          slideTravel(ejectionTime) +
          handgunTravel(WEAPONS.falcon9, ejectionTime),
      );
    default:
      return out.set(0.035, boreY, -0.05);
  }
}

export const releaseTicks = 9;
export const releaseAge = releaseTicks * PHYSICS_STEP;
export const maxSpin = 4 * Math.PI;
export const maxCarry = 22;
// Two full 30 Hz observations. Alias neither half of a 30 Hz turn
// into a faster or slower flick on alternating simulation steps.
const windowTicks = 4;
export type Momentum = {
  shooterVelocity: [number, number, number];
  angularVelocity: [number, number, number];
};

function rate(delta: Quaternion, seconds: number, out: Vector3) {
  out.set(delta.x, delta.y, delta.z);
  const n = out.length();
  if (n > 0)
    out.multiplyScalar(
      ((delta.w < 0 ? -1 : 1) *
        Math.min(maxSpin, (2 * Math.atan2(n, Math.abs(delta.w))) / seconds)) /
        n,
    );
  return out;
}

// Only completed physics poses go into the history. A draw preview or a
// second input edge on this tick must never shorten the sampling window.
export class BrassMotion {
  private readonly samples = Array.from({ length: windowTicks }, () => ({
    eye: new Vector3(),
    view: new Quaternion(),
    offset: new Vector3(),
    rotation: new Quaternion(),
  }));
  private next = 0;
  private count = 0;
  private last = -Infinity;
  private readonly delta = new Quaternion();
  private readonly local = new Quaternion();
  private readonly angular = new Vector3();
  private readonly turn = new Vector3();
  private readonly velocity = new Vector3();
  private readonly arm = new Vector3();
  private readonly temp = new Vector3();

  reset() {
    this.count = 0;
  }
  private continuous(tick: number, eye: Vector3) {
    return (
      this.count > 0 &&
      tick === this.last + 1 &&
      this.samples[
        (this.next + windowTicks - 1) % windowTicks
      ].eye.distanceToSquared(eye) <
        (16 * PHYSICS_STEP) ** 2
    );
  }
  record(
    tick: number,
    camera: Camera,
    position: Vector3,
    rotation: Quaternion,
  ) {
    if (!this.continuous(tick, camera.position)) this.reset();
    const prev = this.samples[this.next];
    prev.eye.copy(camera.position);
    prev.view.copy(camera.quaternion);
    this.delta.copy(camera.quaternion).invert();
    prev.offset
      .subVectors(position, camera.position)
      .applyQuaternion(this.delta);
    prev.rotation.multiplyQuaternions(this.delta, rotation);
    this.next = (this.next + 1) % windowTicks;
    this.count = Math.min(windowTicks, this.count + 1);
    this.last = tick;
  }

  at(
    tick: number,
    camera: Camera,
    position: Vector3,
    rotation: Quaternion,
    body: Vector3,
    weapon: WeaponId,
  ): Momentum {
    const { velocity, arm, delta, turn, angular, temp } = this;
    angular.setScalar(0);
    velocity.setScalar(0);
    if (this.continuous(tick, camera.position)) {
      const past =
        this.samples[(this.next + windowTicks - this.count) % windowTicks];
      const dt = this.count * PHYSICS_STEP;
      // The eye turns about its own centre. The hand moves independently
      // in eye space, including recoil, reload work and the aiming spring.
      const view = camera.quaternion;
      rate(delta.copy(past.view).invert().premultiply(view), dt, turn);
      arm.subVectors(position, camera.position);
      velocity.crossVectors(turn, arm);
      delta.copy(view).invert();
      arm.applyQuaternion(delta);
      this.local.multiplyQuaternions(delta, rotation);

      // Extraction is easing to a stop. A full-window chord would still
      // include the punch. Use the last two hand intervals for the tangent.
      const extracting = weapon === "kestrel" && this.count >= 2;
      const latest = this.samples[(this.next + windowTicks - 1) % windowTicks];
      const previous =
        this.samples[(this.next + windowTicks - 2) % windowTicks];
      const a = extracting ? latest : past;
      const h = extracting ? PHYSICS_STEP : dt;
      temp.subVectors(arm, a.offset).divideScalar(h);
      rate(delta.copy(a.rotation).invert().premultiply(this.local), h, angular);
      if (extracting) {
        temp
          .multiplyScalar(2)
          .addScaledVector(arm.sub(previous.offset), -0.5 / h);
        angular
          .multiplyScalar(2)
          .addScaledVector(
            rate(
              delta.copy(previous.rotation).invert().premultiply(this.local),
              2 * h,
              arm,
            ),
            -1,
          );
      }
      velocity.add(temp.applyQuaternion(view));
      angular.applyQuaternion(view).add(turn).clampLength(0, maxSpin);
      portOffset(weapon, arm).applyQuaternion(rotation);
      velocity.add(temp.crossVectors(angular, arm)).clampLength(0, 6);

      // Player travel is a one-step chord. In free fall it measures the
      // midpoint speed. Extrapolate half a step only under gravity, never
      // across a jump impulse, landing or camera cut.
      if (this.count >= 2) {
        const dy = body.y - (latest.eye.y - previous.eye.y) / PHYSICS_STEP;
        if (Math.abs(dy - GRAVITY * PHYSICS_STEP) < 0.01) velocity.y += dy / 2;
      }
    }
    // Already includes platform travel, contacts and vertical motion.
    velocity.add(body).clampLength(0, maxCarry);
    return {
      shooterVelocity: velocity.toArray(),
      angularVelocity: angular.toArray(),
    };
  }
}
