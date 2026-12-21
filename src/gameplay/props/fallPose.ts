import { MathUtils, Quaternion, Vector3 } from "three";
import type { Model } from "./propBodies";

/** A short, looping motion layered onto the joint springs. No body is
 * animated directly, so a peg, a wall or a grip can interrupt the reach. */
export class FallPose {
  private phase = 0;
  private swing = 0;
  private lag = 0;
  private spread = 0;
  private reach = 0;
  private lead = 1;
  private pitch = 0;
  private roll = 0;
  private down = new Vector3();
  private inverse = new Quaternion();

  update(dt: number, rotation: Quaternion, vy: number, clearance: number) {
    const rising = MathUtils.smoothstep(vy, 2, 5);
    const falling = MathUtils.smoothstep(-vy, 0.8, 3.25);
    this.spread = MathUtils.damp(this.spread, rising, 12, dt);

    // Faster scissoring on launch, a slower curl on descent. Phase carries
    // through the apex instead of restarting the motion at the top.
    const flight = Math.max(this.spread, falling);
    if (flight > 0.01)
      this.phase = (this.phase + dt * (3.6 + rising * 6.5)) % (2 * Math.PI);
    else this.phase = 0;
    this.swing = flight * Math.sin(this.phase);
    this.lag = flight * Math.sin(this.phase - 0.85);

    // Let the lower hand break a forward or sideways fall. Keep the
    // opposite hand up, and cover the head with both in a backwards fall.
    const imminent =
      1 - MathUtils.smoothstep(clearance, 0.75, 1 + Math.max(0, -vy) * 0.4);
    const down = this.down
      .set(0, -1, 0)
      .applyQuaternion(this.inverse.copy(rotation).invert());
    const accessible = MathUtils.smoothstep(
      Math.max(down.x, Math.abs(down.z)),
      0.4,
      0.85,
    );
    const reach = imminent * falling * accessible * (down.x > -0.35 ? 1 : 0);
    // Don't swap arms every tick when falling almost face down.
    if (Math.abs(down.z) > 0.22) this.lead = Math.sign(down.z);
    this.reach = MathUtils.damp(this.reach, reach * this.lead, 22, dt);
    if (reach > 0) {
      this.pitch = Math.max(0, Math.atan2(down.x, -down.y) - 0.21);
      this.roll = -Math.asin(MathUtils.clamp(down.z, -1, 1));
    }
    return Math.max(rising, falling * (0.88 + 0.12 * imminent));
  }

  angle(
    model: Model,
    side: number,
    axis: string,
    guard: number,
    flung: number,
  ) {
    const pose = MathUtils.lerp(guard, flung, this.spread);
    const reach = Math.max(0, side * this.reach);
    if (model === "arm") {
      if (axis === "z")
        return MathUtils.lerp(
          pose + side * this.swing * 0.24,
          this.pitch,
          reach,
        );
      if (axis === "x") return MathUtils.lerp(pose, this.roll, reach);
      return pose * (1 - reach);
    }
    if (axis !== "z") return pose;
    if (model === "forearm")
      return MathUtils.lerp(pose + side * this.lag * 0.19, 0.42, reach);
    if (model === "leg") return pose - side * this.swing * 0.29;
    if (model === "shin") return pose + side * this.lag * 0.3;
    return pose;
  }
}
