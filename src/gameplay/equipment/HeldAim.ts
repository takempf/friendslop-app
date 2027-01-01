import { Quaternion, Vector3 } from "three";

export interface Handling {
  massKg: number;
  lengthM: number;
  /** Optional multiplier on the spring's tracking delay without changing physical mass or length. */
  trackingDelayScale?: number;
}

// Keep a slung item in front of the player even on an instantaneous about-face.
const MAX_TRAIL = 0.35;
const minAlignment = Math.cos(MAX_TRAIL);
const identity = new Quaternion();
// Auto aim takes twice as long as the player to swing the same item. This
// many spring delays covers the whole correction, including the soft finish.
const ASSIST_DELAYS = 5.5;

/** The sight line lives in world space so turning the camera leaves the item
 * behind. Both a change of aim and a shot act on the same damped spring. */
export class HeldAim {
  readonly direction = new Vector3(0, 0, -1);
  /** Radius of the shot cone at one metre from the muzzle. */
  spread = 0;
  private readonly goal = new Vector3();
  private readonly lastTurn = new Vector3();
  private readonly previewGoal = new Vector3();
  private previewInterval = 0;
  private readonly velocity = new Vector3();
  private readonly offset = new Vector3();
  private readonly step = new Vector3();
  private readonly turn = new Quaternion();
  private rate = 0;
  private readonly correction = new Vector3();
  private readonly remaining = new Vector3();
  private assistTarget = -1;
  private assistTime = Infinity;

  get trackingDelay() {
    return 2 / this.rate;
  }

  reset(
    { massKg, lengthM, trackingDelayScale = 1 }: Handling,
    orientation: Quaternion,
  ): void {
    // Seconds to peak response. Extra reach makes a long barrel slower to turn.
    this.rate =
      1 / ((0.009 + 0.009 * massKg + 0.024 * lengthM) * trackingDelayScale);
    this.direction.set(0, 0, -1).applyQuaternion(orientation);
    this.spread = 0;
    this.goal.copy(this.direction);
    this.lastTurn.set(0, 0, 0);
    this.previewInterval = 0;
    this.velocity.set(0, 0, 0);
    this.correction.set(0, 0, 0);
    this.assistTarget = -1;
    this.assistTime = Infinity;
  }

  /** Ease from the player's own sight line onto an auto aim target: quick to
   * move, slow to settle. The player's turns pass straight through, and once
   * settled a moving target is followed without lag. A target of -1 eases
   * back out. An explicit manual or unassisted input clears the correction
   * immediately without clearing the item’s inertia or recoil. */
  steer(
    look: Vector3,
    assisted: Vector3,
    target: number | undefined,
    delta: number,
    out: Vector3,
  ) {
    // A second action on the same tick must not restart acquisition.
    if (delta <= 0) return out.addVectors(look, this.correction).normalize();
    if (target === undefined) {
      this.assistTarget = -1;
      this.assistTime = Infinity;
      this.correction.set(0, 0, 0);
      return out.copy(look);
    }
    if (target !== this.assistTarget) {
      this.assistTarget = target;
      this.assistTime = 0;
      this.remaining.copy(this.correction).add(look).sub(assisted);
    }
    this.assistTime += delta;
    const left = Math.max(
      0,
      1 - this.assistTime / (ASSIST_DELAYS * this.trackingDelay),
    );
    this.correction
      .subVectors(assisted, look)
      .addScaledVector(this.remaining, left ** 3);
    return out.addVectors(look, this.correction).normalize();
  }

  /** An angular impulse changes velocity only. The shot that caused it has
   * already left the muzzle. Resolve kick in the shooter's right/up axes. */
  kick(orientation: Quaternion, up: number, right: number) {
    this.previewInterval = 0;
    this.step.set(right, up, 0).applyQuaternion(orientation);
    this.velocity.add(this.step);
    this.velocity.addScaledVector(
      this.direction,
      -this.velocity.dot(this.direction),
    );
  }

  advance(goal: Vector3, delta: number) {
    if (delta <= 0) return this.direction;
    this.previewInterval = 0;
    if (this.direction.dot(goal) < minAlignment) {
      this.lastTurn.set(0, 0, 0);
      this.turn.setFromUnitVectors(this.direction, goal);
      this.turn.rotateTowards(identity, MAX_TRAIL);
      this.direction.applyQuaternion(this.turn);
      this.velocity.applyQuaternion(this.turn);
    } else {
      // A stationary goal between ticks makes steady turns slow down then
      // catch up every tick. Continue only motion shared by two successive
      // turns, so a single flick or a reversal doesn't generate extra travel.
      const turn = this.step.subVectors(goal, this.goal);
      const shared = turn.dot(this.lastTurn);
      if (shared > 0) {
        this.previewGoal
          .copy(goal)
          .addScaledVector(turn, Math.min(1, shared / turn.lengthSq()))
          .normalize();
        this.previewInterval = delta;
      }
      this.lastTurn.copy(turn);
    }
    this.goal.copy(goal);
    return this.solve(delta, this.direction, true);
  }

  /** Extrapolate only the fractional render tick, without feeding the result
   * back into the next shot or changing the simulation at high refresh rates. */
  sample(seconds: number, out: Vector3) {
    if (this.previewInterval > 0) {
      const alpha = Math.min(1, seconds / this.previewInterval);
      this.solve(this.previewInterval, out, false, this.previewGoal);
      return out.lerp(this.direction, 1 - alpha).normalize();
    }
    return this.solve(seconds, out, false);
  }

  private solve(dt: number, out: Vector3, commit: boolean, goal = this.goal) {
    // Closed-form critically damped step on the short chord between unit rays.
    const decay = Math.exp(-this.rate * dt);
    this.offset.subVectors(this.direction, goal);
    this.step
      .copy(this.velocity)
      .addScaledVector(this.offset, this.rate)
      .multiplyScalar(dt);
    out
      .copy(this.offset)
      .add(this.step)
      .multiplyScalar(decay)
      .add(goal)
      .normalize();
    if (commit) {
      this.velocity
        .addScaledVector(this.step, -this.rate)
        .multiplyScalar(decay);
      this.velocity.addScaledVector(out, -this.velocity.dot(out));
    }
    return out;
  }
}
