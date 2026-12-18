export const LAB_SCOPE = "summit-physics:v1";

// The gallery opens west. Negative X leads deeper into the test hall.
export const LAB = {
  entrance: -2,
  // Only widen once clear of the neighbouring court and range.
  entryHalfWidth: 9.5,
  hall: -14,
  back: -62,
  z: -20,
  halfWidth: 18,
  ceiling: 15,
  rackX: -5.5,
  rackZ: -16.8,
  reset: [-4.92, 1.32, -23.2] as [number, number, number],
  pivot: [-39, 6.6, -30] as [number, number, number],
  dummy: [-34, 0, -9] as [number, number, number],
};
export const POOL = {
  x: -25,
  z: LAB.z,
  halfX: 5,
  halfZ: 6,
  bottom: -1.25,
  water: -0.26,
};
export const PEGS = {
  wall: LAB.back + 0.24,
  length: 2.8,
  pitch: 2.4,
  rise: 1.48,
  bottom: 1.05,
  rows: 8,
  columns: 9,
};
export const pegCenters = Array.from({ length: PEGS.rows }, (_, row) => {
  const count = PEGS.columns - (row % 2);
  const y = PEGS.bottom + (PEGS.rows - row - 1) * PEGS.rise;
  return Array.from({ length: count }, (_, i) => ({
    y,
    z: LAB.z + (i - (count - 1) / 2) * PEGS.pitch,
  }));
}).flat();
export const DROP_RESET: [number, number, number] = [
  PEGS.wall + 0.21,
  LAB.reset[1],
  LAB.z + 13.8,
];
// The highest row has a centre peg. Land the dummy slightly off centre.
export const DROP: [number, number, number] = [
  PEGS.wall + PEGS.length * 0.52,
  LAB.ceiling - 3.15,
  LAB.z + 0.19,
];
export function labHalfWidth(x: number) {
  return x < LAB.hall ? LAB.halfWidth : LAB.entryHalfWidth;
}
export function inLab(p: { x: number; z: number }) {
  return (
    p.x < LAB.entrance &&
    p.x > LAB.back &&
    Math.abs(p.z - LAB.z) < labHalfWidth(p.x)
  );
}
