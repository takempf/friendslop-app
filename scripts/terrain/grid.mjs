// Cell centres in metres relative to the centre of the court glazing.
// +X is east, +Z is south. Elevation is relative to the design lake datum.
export const n = 769,
  step = 6,
  mid = (n - 1) / 2,
  count = n * n;
export const xAt = (i) => ((i % n) - mid) * step;
export const zAt = (i) => (Math.floor(i / n) - mid) * step;
export const cell = (x, z) =>
  Math.round(z / step + mid) * n + Math.round(x / step + mid);
export const field = () => new Float32Array(count);
export const clamp = (t) => Math.min(1, Math.max(0, t));
export const mix = (a, b, t) => a + (b - a) * t;
export function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export const bell = (t) => Math.exp(-t * t);
export const neighbours = [-n - 1, -n, -n + 1, -1, 1, n - 1, n, n + 1];
export const length = neighbours.map((k) =>
  Math.abs(k) === 1 || Math.abs(k) === n ? step : step * Math.SQRT2,
);
export function randomStream(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export function variation(seed) {
  const random = randomStream(seed);
  const values = Float32Array.from(
    { length: 256 * 256 },
    () => 2 * random() - 1,
  );
  function at(x, z) {
    return values[(x & 255) + 256 * (z & 255)];
  }
  return (x, z, size) => {
    x = x / size + 27.31;
    z = z / size + 43.77;
    const i = Math.floor(x),
      j = Math.floor(z);
    const a = smooth(i, i + 1, x),
      b = smooth(j, j + 1, z);
    return mix(
      mix(at(i, j), at(i + 1, j), a),
      mix(at(i, j + 1), at(i + 1, j + 1), a),
      b,
    );
  };
}
