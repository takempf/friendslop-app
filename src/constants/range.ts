// Metres, facing west (-X). The rail centres also drive scoring and lock-on.
export const RANGE = {
  entrance: -2,
  back: -54,
  z: -25,
  halfWidth: 8,
  ceiling: 6.4,
  firingLine: -10,
  laneWidth: 4.25,
  railHeight: 4.35,
  rackX: -4.65,
} as const;

export const CONSOLE_X = (RANGE.entrance + RANGE.firingLine) / 2;
export const CONSOLE_WALL = RANGE.z + RANGE.halfWidth;
export function trialButton(index: number): [number, number, number] {
  return [CONSOLE_X + (1 - index) * 1.33, 1.39, CONSOLE_WALL - 1.23];
}

export const LANES = [1, 0, -1].map((side) => RANGE.z + side * RANGE.laneWidth);
export const TARGETS = [6, 11, 16, 24, 30, 36].map((distance, index) => {
  const lane = index % LANES.length;
  return {
    lane,
    distance,
    y: index < LANES.length ? 1.8 : 2.55,
    x: RANGE.firingLine - distance,
    z: LANES[lane] + (index < LANES.length ? -1.25 : 1.25),
    // The four square practice plates use IDs 2–5.
    plateId: 6 + index,
  };
});

export function inRange(p: { x: number; z: number }) {
  return (
    p.x < RANGE.entrance - 0.25 &&
    p.x > RANGE.back &&
    Math.abs(p.z - RANGE.z) < RANGE.halfWidth - 0.25
  );
}
