import { MathUtils } from "three";

export const DAY_MS = 16 * 60 * 1000;
const minuteMs = DAY_MS / 1440;
const duration = 1500;
const { euclideanModulo, lerp, smoothstep } = MathUtils;

// Solar angle zero is sunrise. The wall display starts at midnight.
function minutesAt(time: number) {
  return euclideanModulo(time + DAY_MS / 4, DAY_MS) / minuteMs;
}

type Transition = { start: number; from: number; to: number };

/** Share one time change, not a stream of clock ticks. A peer can evaluate
 * the same transition midway through it or long after the cycle resumes. */
export class DayClock {
  private epoch = 0;
  private time = 0;
  private transition?: Transition;

  get minutes() {
    return minutesAt(this.time);
  }

  get target() {
    const t = this.transition;
    return t && this.epoch < t.start + duration ? minutesAt(t.to) : null;
  }

  seek(minutes: number) {
    // Keep the orbit continuous across midnight, including during a retarget.
    const delta = euclideanModulo(minutes - this.minutes + 720, 1440) - 720;
    this.transition = {
      start: this.epoch,
      from: this.time,
      to: this.time + delta * minuteMs,
    };
    return this.transition;
  }

  receive(record: Record<string, unknown>) {
    const { start, from, to } = record;
    if (
      typeof start === "number" &&
      Number.isFinite(start) &&
      typeof from === "number" &&
      Number.isFinite(from) &&
      typeof to === "number" &&
      Math.abs(to - from) <= DAY_MS / 2 + 1
    )
      this.transition = { start, from, to };
  }

  update(epoch: number) {
    this.epoch = epoch;
    const t = this.transition;
    if (!t) {
      this.time = epoch;
      return epoch;
    }
    const elapsed = epoch - t.start;
    this.time =
      elapsed < duration
        ? lerp(t.from, t.to, smoothstep(elapsed, 0, duration))
        : t.to + (elapsed - duration);
    return this.time;
  }
}
