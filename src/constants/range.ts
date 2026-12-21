// Metres. Players enter from the south and look downrange along -Z.
export const RANGE = {
  x: 6,
  entrance: -30,
  // Nine 12 m bays beyond the firing line leave 8 m behind the 100 m signs.
  back: -150,
  halfWidth: 14,
  wallInset: 0.2,
  pierInset: 1,
  ceiling: 12,
  firingLine: -42,
  laneWidth: 7,
  railHeight: 5,
  rackZ: -35,
  rackOffset: -1.85,
} as const;

export const RANGE_DESK: [number, number, number] = [
  RANGE.x - RANGE.halfWidth + 0.95,
  1.64,
  (RANGE.entrance + RANGE.firingLine) / 2,
];

// Looking east from the racks, +Z runs left to right across the four samples.
export const impactBay = {
  face: RANGE.x + RANGE.halfWidth - RANGE.wallInset - 0.38,
  y: 1.6,
  z: RANGE_DESK[2],
  height: 1.9,
  width: 1.56,
  pitch: 1.78,
} as const;
export const impactPanels = (
  [
    { id: "concrete", surface: "concrete", label: "Concrete" },
    { id: "glass", surface: "glass", label: "Glass" },
    { id: "obsidian", surface: "obsidian", label: "Obsidian" },
    { id: "wood", surface: "plywood", label: "Wood" },
  ] as const
).map((panel, i, panels) => ({
  ...panel,
  z: impactBay.z + (i - (panels.length - 1) / 2) * impactBay.pitch,
}));

export function trialButton(lane: number): [number, number, number] {
  return [LANES[lane], 0.84, RANGE.firingLine + 0.5];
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

export const LANE_TARGETS = LANES.map((_, lane) =>
  TARGETS.flatMap((target, i) => (target.lane === lane ? [i] : [])),
);

export function inRange(p: { x: number; z: number }) {
  return (
    p.z < RANGE.entrance - 0.25 &&
    p.z > RANGE.back &&
    Math.abs(p.x - RANGE.x) < RANGE.halfWidth - 0.25
  );
}
