// Shared by the offline exporter and game. Coordinates in the study are
// relative to the centre of the court glazing. +Z looks into the cove.
export const WATER_Y = -68;
export const windowX = 6,
  windowZ = 13.24;
export const basinZ = windowZ - 285;
export const lakeWidth = 3264;
export const depthSize = 256;

function axis(start: number, intervals: [number, number][]) {
  const points = [start];
  for (const [end, count] of intervals) {
    for (let i = 1; i <= count; i++)
      points.push(start + ((end - start) * i) / count);
    start = end;
  }
  return points;
}

// Spend samples on the glass, cliff lip and the two sides of the channel.
// The island patches end below water, well inside the caldera wall.
const xs = axis(-552, [
  [-174, 19],
  [-48, 14],
  [-20, 7],
  [20, 24],
  [57, 12],
  [168, 11],
  [528, 18],
]);
const zs = axis(-852, [
  [-180, 28],
  [-60, 10],
  [-25, 10],
  [0, 10],
  [12, 12],
  [48, 12],
  [120, 9],
  [240, 12],
]);
const ventX = axis(-366, [
  [-246, 15],
  [6, 32],
]);
const ventZ = axis(240, [
  [288, 8],
  [666, 45],
]);
export const columns = xs.length;
export const ventStart = columns * zs.length;
export const ventColumns = ventX.length;
export const rimStart = ventStart + ventColumns * ventZ.length;
export const rimRows = 37;
const sectors = 480;

export function terrainGrid() {
  const positions = new Float32Array(3 * (rimStart + sectors * rimRows));
  const indices: number[] = [];
  let k = 0;
  function point(x: number, z: number) {
    positions[3 * k] = x + windowX;
    positions[3 * k + 2] = z + windowZ;
    k++;
  }
  function patch(across: number[], along: number[]) {
    const stride = across.length;
    for (const z of along)
      for (const x of across) {
        const a = k;
        point(x, z);
        if (x === across.at(-1) || z === along.at(-1)) continue;
        indices.push(a, a + stride, a + stride + 1, a, a + stride + 1, a + 1);
      }
  }
  patch(xs, zs);
  patch(ventX, ventZ);

  // Bias resolution towards the southern and eastern windows. Every
  // elevation in the ring comes from the same field as the two islands.
  for (let i = 0; i < sectors; i++) {
    const a = (i * 2 * Math.PI) / sectors;
    const heading = a - 0.31 * Math.sin(a - Math.PI / 4);
    for (let j = 0; j < rimRows; j++) {
      const r = 990 + 28 * j;
      const a = k;
      point(Math.cos(heading) * r, Math.sin(heading) * r - 285);
      if (j === 0) continue;
      const b = rimStart + ((i + 1) % sectors) * rimRows + j;
      indices.push(a - 1, b - 1, b, a - 1, b, a);
    }
  }
  return { positions, indices };
}
