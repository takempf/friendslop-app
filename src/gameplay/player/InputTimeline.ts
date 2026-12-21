import {
  createEmptyFrame,
  type ButtonTransition,
  type InputFrame,
  type MovementSample,
} from "@/engine/input/actions";
import { MAX_PHYSICS_DELTA, PHYSICS_STEP } from "@/engine/physics/frameOrder";
import type { FrameTrace } from "@/gameplay/frameTrace";

// Room for the manager's full 128-edge burst plus intervening motion samples.
const CAPACITY = 256;
const STEP_MS = PHYSICS_STEP * 1000;

// Existing adapters supply angular deltas. Only an explicit rad/s channel
// is integrated over time, including partial ticks when the rate changes.
type Motion = Pick<InputFrame, "moveX" | "moveY" | "lookYaw" | "lookPitch"> & {
  yawRate?: number;
  pitchRate?: number;
};
type MotionSample<T> = Motion & { time: number; viewYaw?: number; view?: T };
type ActionEdge<T> = ButtonTransition & { context?: T };
type Observation<T> = ActionEdge<T> | MovementSample | MotionSample<T>;
export type InputCommand<T = unknown> = ReturnType<InputTimeline<T>["consume"]>;

/** One per session. Observe InputManager from the start of the physics clock.
 * Only Rapier's before-step callback advances the tick number. All timestamps
 * are milliseconds on the same monotonic clock as input events. */
export class InputTimeline<T = unknown> {
  private readonly pending: Observation<T>[] = [];
  private readonly latestEdges: ActionEdge<T>[] = [];
  private originMs: number | undefined;
  private latestMotion?: MotionSample<T>;
  private view?: T;
  private viewYaw = 0;
  private tick = 0;
  private resumeMs = -Infinity;
  private cancelled = false;
  private buttons = createEmptyFrame().buttons;
  private moveX = 0;
  private moveY = 0;
  private yawRate = 0;
  private pitchRate = 0;

  constructor(originMs?: number) {
    this.originMs = originMs;
  }

  /** Copy the sample immediately. Button times can precede the frame that
   * delivered them. A polled axis is known only at the time of observation. */
  sample(
    timeMs: number,
    frame: Motion,
    transitions: readonly ButtonTransition[] = [],
    deltaSeconds = 0,
    movement: readonly MovementSample[] = [],
  ): void {
    this.latestEdges.length = 0;
    // The first sample and Rapier share the same render delta. Loading and
    // Suspense can happen well before that first frame.
    this.originMs ??= timeMs - deltaSeconds * 1000 - this.tick * STEP_MS;
    if (deltaSeconds > MAX_PHYSICS_DELTA) {
      // Rapier drops time beyond the cap. Skip that time in our deadlines too,
      // preserving the partial tick already in its accumulator.
      this.originMs += (deltaSeconds - MAX_PHYSICS_DELTA) * 1000;
      this.resumeMs = timeMs;
      this.cancel();
      return;
    }
    if (timeMs < this.resumeMs) return;
    if (
      this.pending.length + transitions.length + movement.length + 1 >
      CAPACITY
    ) {
      this.cancel();
      return;
    }
    for (const { action, down, time } of transitions) {
      // An event queued by the OS before suspension can arrive after resume.
      if (action !== "menu" && time >= this.resumeMs) {
        const edge = { action, down, time };
        this.latestEdges.push(edge);
        this.insert(edge);
      }
    }
    for (const { time, moveX, moveY } of movement) {
      if (time >= this.resumeMs) this.insert({ time, moveX, moveY });
    }
    const { moveX, moveY, lookYaw, lookPitch, yawRate, pitchRate } = frame;
    this.latestMotion = {
      time: timeMs,
      moveX,
      moveY,
      lookYaw,
      lookPitch,
      yawRate,
      pitchRate,
    };
    this.insert(this.latestMotion);
  }

  /** The display resolves manual aim immediately. Save the
   * resulting heading with its sample so earlier catch-up ticks can't see it. */
  setViewYaw(yaw: number) {
    if (this.latestMotion) this.latestMotion.viewYaw = yaw;
  }

  /** Continuous actions use the last view known at the tick deadline. */
  setViewContext(view: T | undefined) {
    if (this.latestMotion) this.latestMotion.view = view;
  }

  /** Bind the resolved view/target to this sample only. Later frames may
   * change them before Rapier consumes the edge. */
  captureActions(resolve: (edge: ButtonTransition) => T | undefined) {
    for (const edge of this.latestEdges) {
      const context = resolve(edge);
      if (context !== undefined) edge.context = context;
    }
    this.latestEdges.length = 0;
  }

  private insert(entry: Observation<T>) {
    // Usually append. Keep capture order on timestamp ties, even when a
    // delayed keyboard event precedes a previously sampled device.
    let index = this.pending.length;
    while (index > 0 && this.pending[index - 1].time > entry.time) index--;
    if (index === this.pending.length) this.pending.push(entry);
    else this.pending.splice(index, 0, entry);
  }

  /** Cancel before processing any fresh input. Never turn a lost hold into
   * a release, which would throw a ball or fire a weapon. */
  cancel() {
    this.pending.length = 0;
    this.latestEdges.length = 0;
    this.latestMotion = undefined;
    this.view = undefined;
    this.buttons = createEmptyFrame().buttons;
    this.moveX = this.moveY = this.yawRate = this.pitchRate = 0;
    this.cancelled = true;
  }

  consume(trace?: FrameTrace | null) {
    const tick = ++this.tick;
    if (trace) trace.frame.steps++;
    const deadlineMs = (this.originMs ?? 0) + tick * STEP_MS;
    let cursor = deadlineMs - STEP_MS;
    let lookYaw = 0,
      lookPitch = 0;
    const transitions: ActionEdge<T>[] = [];
    let count = 0;

    for (const entry of this.pending) {
      if (entry.time > deadlineMs) break;
      count++;
      if ("action" in entry) {
        // After cancellation an eventual release can arrive without a press.
        if (this.buttons[entry.action] !== entry.down) {
          trace?.edge("button", entry.time, deadlineMs, performance.now());
          this.buttons[entry.action] = entry.down;
          transitions.push(entry);
        }
      } else {
        this.moveX = entry.moveX;
        this.moveY = entry.moveY;
        if (!("lookYaw" in entry)) {
          trace?.edge("movement", entry.time, deadlineMs, performance.now());
          continue;
        }
        if (entry === this.latestMotion) this.latestMotion = undefined;
        this.view = entry.view;
        if (entry.viewYaw !== undefined) this.viewYaw = entry.viewYaw;
        const at = Math.max(cursor, entry.time);
        const seconds = (at - cursor) / 1000;
        lookYaw += this.yawRate * seconds + entry.lookYaw;
        lookPitch += this.pitchRate * seconds + entry.lookPitch;
        cursor = at;
        this.yawRate = entry.yawRate ?? 0;
        this.pitchRate = entry.pitchRate ?? 0;
      }
    }
    if (count) {
      this.pending.copyWithin(0, count);
      this.pending.length -= count;
    }
    const seconds = (deadlineMs - cursor) / 1000;
    const frame: InputFrame = {
      buttons: { ...this.buttons },
      moveX: this.moveX,
      moveY: this.moveY,
      lookYaw: lookYaw + this.yawRate * seconds,
      lookPitch: lookPitch + this.pitchRate * seconds,
    };
    const cancelled = this.cancelled;
    this.cancelled = false;
    return {
      tick,
      deadlineMs,
      frame,
      transitions,
      cancelled,
      viewYaw: this.viewYaw,
      view: this.view,
    };
  }
}
