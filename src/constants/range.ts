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
  counterHeight: 1.1,
  railHeight: 5,
  rackZ: -35,
  rackOffset: -1.85,
} as const;

export const RANGE_DESK: [number, number, number] = [
  RANGE.x - 2.32,
  RANGE.counterHeight + 0.69,
  RANGE.firingLine,
];

// Looking east from the racks, +Z runs left to right across the four samples.
export const impactBay = {
  face: RANGE.x + RANGE.halfWidth - RANGE.wallInset - 0.38,
  y: 1.6,
  z: (RANGE.entrance + RANGE.firingLine) / 2,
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

export const TARGET_RADIUS = 0.68;
// Paint, hit testing and the terminal legend share the same zones.
export const RINGS = [
  { radius: 1 / 3, color: "#ff4826", damage: 4, points: 20 },
  { radius: 2 / 3, color: "#163984", damage: 2, points: 5 },
  { radius: 1, color: "#fff9df", damage: 1, points: 1 },
] as const;

function face(offset: number, y: number, distance: number) {
  return { x: RANGE.x + offset, y, z: RANGE.firingLine - distance, distance };
}

// The first wave also forms the near part of the free practice layout.
const near = [
  face(1.55, 1.8, 8),
  face(-11.5, 1.8, 14),
  face(11.5, 2.6, 20),
  face(-5.8, 2.8, 20),
  face(-1.8, 1.6, 14),
];
export const TARGETS = [...near, face(4, 2.55, 50)].map((target, index) => ({
  ...target,
  // Keep network IDs stable. Retired court and range plates used IDs 0–5.
  plateId: 6 + index,
}));

export const WAVE_SIZE = near.length;
function row(distance: number, spacing: number, alternate: boolean) {
  return Array.from({ length: WAVE_SIZE }, (_, i) =>
    face((i - 2) * spacing, (i % 2 === 0) === alternate ? 2.75 : 1.8, distance),
  );
}

export const RANGE_MODES = [
  {
    name: "Stationary",
    seconds: 60,
    targets: [...near, ...row(30, 5.75, true)],
  },
  {
    name: "Moving",
    seconds: 120,
    targets: [14, 20, 30, 45].flatMap((d, i) => row(d, 5.4, i % 2 === 0)),
  },
  {
    name: "Long range",
    seconds: 180,
    targets: [30, 40, 50, 60, 75, 90].flatMap((d, i) => row(d, 5, i % 2 === 0)),
  },
];

export function inRange(p: { x: number; z: number }) {
  return (
    p.z < RANGE.entrance - 0.25 &&
    p.z > RANGE.back &&
    Math.abs(p.x - RANGE.x) < RANGE.halfWidth - 0.25
  );
}
