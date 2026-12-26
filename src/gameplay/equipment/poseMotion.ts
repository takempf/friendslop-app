import { MathUtils } from "three";

// Fast take-up, long brake. Zero velocity at both ends, peak speed at 1/3.
export function settle(t: number, start: number, end: number) {
  const u = MathUtils.clamp((t - start) / (end - start), 0, 1);
  return 1 - (1 - u) ** 3 * (1 + 3 * u);
}

export function tap(t: number, start: number, peak: number, end: number) {
  return t < peak ? settle(t, start, peak) : 1 - settle(t, peak, end);
}
