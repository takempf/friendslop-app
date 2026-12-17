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
  enabled: false,
  frame: new Samples(),
  physics: new Samples(),
  delay: new Samples(),
  age: new Samples(),
  bytes: 0,
};
