import type { FrameTrace } from "./frameTrace";

/** Bounded samples, collected only while the diagnostics panel is enabled. */
export class Samples {
  private values = new Float32Array(600);
  private count = 0;
  add(value: number) {
    if (Number.isFinite(value))
      this.values[this.count++ % this.values.length] = value;
  }
  percentiles() {
    if (!this.count) return "—";
    const sorted = this.values.slice(0, this.count).sort();
    return [0.5, 0.95, 0.99]
      .map((f) => sorted[Math.ceil(f * sorted.length) - 1].toFixed(1))
      .join(" / ");
  }
}
export const metrics = {
  frameTarget: 60,
  trace: null as FrameTrace | null,
  get enabled() {
    return this.trace !== null;
  },
  age: new Samples(),
  bytes: 0,
};
