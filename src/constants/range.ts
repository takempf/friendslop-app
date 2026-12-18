// Metres. Players enter from the south and look downrange along -Z.
export const RANGE = {
  x: 6,
  entrance: -30,
  back: -102,
  halfWidth: 14,
  ceiling: 12,
  firingLine: -42,
  laneWidth: 7,
  railHeight: 5,
  rackZ: -35,
  rackOffset: -1.85,
} as const;

export const CONSOLE_Z = (RANGE.entrance + RANGE.firingLine) / 2;
export const CONSOLE_WALL = RANGE.x - RANGE.halfWidth;
export function trialButton(index: number): [number, number, number] {
  return [CONSOLE_WALL + 1.23, 1.39, CONSOLE_Z + (1 - index) * 1.33];
}

export const LANES = [-1, 0, 1].map((side) => RANGE.x + side * RANGE.laneWidth);
export const TARGET_RADIUS = 0.68;
// Fraction of the face radius, shared by the paint and impact test.
export const BULLSEYE_RADIUS_RATIO = 0.2;
export const TARGETS = [8, 14, 20, 30, 40, 50].map((distance, index) => {
  const lane = index % LANES.length;
  const near = index < LANES.length;
  return {
    lane,
    distance,
    x: LANES[lane] + (near ? 1.55 : -1.55),
    y: near ? 1.8 : 2.55,
    z: RANGE.firingLine - distance,
    // The four practice plates use IDs 2–5.
    plateId: 6 + index,
  };
});

export function inRange(p: { x: number; z: number }) {
  return (
    p.z < RANGE.entrance - 0.25 &&
    p.z > RANGE.back &&
    Math.abs(p.x - RANGE.x) < RANGE.halfWidth - 0.25
  );
}
