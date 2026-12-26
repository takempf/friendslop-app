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
  ceiling: 24,
  rackX: -5.5,
  rackZ: -16.8,
  reset: [-5.5, 1.64, -23.2] as [number, number, number],
  screenTilt: (10 * Math.PI) / 180,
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

// Leave the middle aisle clear between the standing dummy and drop test.
export const BLAST_BAY = {
  x: -47,
  z: -10,
  // Sit just inside the double uprights. The first blast must leave the
  // other two drums outside its four-metre impulse radius.
  single: [-47, 0.456, -12.24],
  pair: [-47, 0.456, -7.76],
  rear: [-47, 0.456, -5.42],
} as const;
// The upper four metres house the suspended dummies, ramp and brackets.
// Keep two metres clear at both ends, including the steel mounting plates.
const dropBayHeight = 4;
const clearance = 2;
const plateHeight = 0.4;
const plateOffset = 0.025;
const rows = 11;
export const PEGS = {
  wall: LAB.back + 0.24,
  length: 2.8,
  pitch: 2.4,
  plateHeight,
  plateOffset,
  rise:
    (LAB.ceiling - dropBayHeight - 2 * clearance - plateHeight) / (rows - 1),
  bottom: clearance + plateHeight / 2 - plateOffset,
  rows,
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
  PEGS.wall + 0.56,
  LAB.reset[1],
  LAB.z + 13.8,
];
// One independent release over each free top peg. Stagger the first
// contacts on the crowns, keeping the outermost drop angled inward.
export const DROP_SLOTS = [0.19, -0.16, 0.18, -0.14, 0.2].map(
  (offset, index) =>
    ({
      anchor: index === 0 ? "drop" : `drop-${index}`,
      position: [
        PEGS.wall + PEGS.length * 0.52,
        LAB.ceiling - 3.15,
        LAB.z - index * PEGS.pitch + offset,
      ],
    }) as const,
);
export type RagdollAnchor = "dummy" | (typeof DROP_SLOTS)[number]["anchor"];

// The lip is the downhill edge of the rolling surface. Positive distances
// run up the ramp along the peg wall, away from the suspended dummies.
export const BARREL_RAMP = {
  lip: LAB.z + 2.95,
  height: LAB.ceiling - 3.2,
  angle: (8 * Math.PI) / 180,
  sections: 5,
  pitch: 1.22,
  depth: 2.24,
  barrels: 9,
};
function labHalfWidth(x: number) {
  return x < LAB.hall ? LAB.halfWidth : LAB.entryHalfWidth;
}
export function inLab(p: { x: number; z: number }) {
  return (
    p.x < LAB.entrance &&
    p.x > LAB.back &&
    Math.abs(p.z - LAB.z) < labHalfWidth(p.x)
  );
}
