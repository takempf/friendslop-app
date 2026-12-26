import * as THREE from "three";

export const BALL_COUNT = 8;
// Stable network IDs beyond the rack balls, range weapons and lab equipment.
// Reserve a full round so a fast shooter never has to recall a live rebound.
export const CHALLENGE_BALL_IDS = Array.from({ length: 27 }, (_, i) => 32 + i);
export const RACK_BALL_IDS = Array.from({ length: BALL_COUNT }, (_, i) => i);
export const BALL_IDS = [...RACK_BALL_IDS, ...CHALLENGE_BALL_IDS];

// World X runs baseline to baseline. The atrium opens on the low-Z sideline.
const foot = 0.3048;
const baseline = 47 * foot;
const sideline = 25 * foot;
const buffer = 4;
const entryZ = -10;
export const COURT = {
  x: 6,
  z: entryZ + sideline + buffer,
  entryZ,
  entryWallDepth: 0.44,
  windowPanes: 18,
  baseline,
  sideline,
  halfLength: baseline + buffer,
  halfWidth: sideline + buffer,
};

export const SCORE_TICKER = { height: 0.66, depth: 0.04, border: 0.03 };

// Halfway from the midcourt entrance to each end wall.
export const RACK_CENTERS = [
  COURT.x - COURT.halfLength / 2,
  COURT.x + COURT.halfLength / 2,
];
export const RACK_WIDTH = 1.56;
export const RACK_DEPTH = 0.38;
export const RACK_Z = entryZ - RACK_DEPTH / 2;
export const RACK_HEIGHT = 1.05;
export const RACK_LINTEL = 2.1;
export const RACK_DIVOT_DEPTH = 0.05;
export const BALL_RADIUS = 0.12;
export const BALL_MASS = 0.62;

// Ball center x-offsets from rack center (4 balls, 0.29m spacing)
export const RACK_SLOT_OFFSETS = [-0.435, -0.145, 0.145, 0.435] as const;

/** World-space center position for each of the 8 ball rack slots.
 *  Balls 0-3 → left rack, 4-7 → right rack. */
export const RACK_SLOT_POSITIONS: [number, number, number][] =
  RACK_CENTERS.flatMap((x) =>
    RACK_SLOT_OFFSETS.map((dx): [number, number, number] => [
      x + dx,
      RACK_HEIGHT - RACK_DIVOT_DEPTH + BALL_RADIUS,
      RACK_Z,
    ]),
  );

export const BOARD_Y = 3.45;
export const BOARD_WIDTH = 1.83;
export const BOARD_HEIGHT = 1.07;
export const BOARD_THICKNESS = 0.075;
export const SCREEN_THICKNESS = 0.025;
export const BOARD_FACE = baseline - 4 * foot;
export const RIM_BRACKET_LENGTH = 0.1524; // 6 in from the board to the ring

// 10 feet = 3.048m
export const RIM_Y = 3.048;
// Interior radius of standard NBA rim: 9 inches = 0.2286m
export const RIM_RADIUS = 0.2286;
export const RIM_ROD_RADIUS = 0.018;
export const RIM_CENTERLINE = RIM_RADIUS + RIM_ROD_RADIUS;
export const RIM_BOLTS = [-1, 1].flatMap((side) =>
  [-1, 1].map((row) => ({ across: side * 0.067, height: row * 0.045 - 0.015 })),
);
export const NET_LOOPS = 12;
export const NET_ANCHOR_DROP = 2 * RIM_ROD_RADIUS + 0.016;

/** Maximum gather rotation applied while holding throw button (just over 1/2 turn = 198°). */
export const BALL_GATHER_ROTATION = (11 * Math.PI) / 10;

// Shared range for grab and interact actions
export const INTERACTION_RANGE = 2.66;

// Measure the three-point arc from each rim and the corners from its centerline.
export const THREE_POINT_ARC_RADIUS = 23.75 * foot;
export const THREE_POINT_CORNER = 22 * foot;

export const RIM_OFFSET = BOARD_FACE - RIM_BRACKET_LENGTH - RIM_RADIUS;
export const HOOPS = ([-1, 1] as const).map((end) => ({
  end,
  yaw: (end * Math.PI) / 2,
  faceX: COURT.x + end * BOARD_FACE,
  rim: new THREE.Vector3(COURT.x + end * RIM_OFFSET, RIM_Y, COURT.z),
}));
export type Hoop = (typeof HOOPS)[number];

// Backboard target square dimensions (0.59m × 0.45m standard target rectangle)
export const BACKBOARD_SQUARE_WIDTH = 0.59;
export const BACKBOARD_SQUARE_HEIGHT = 0.45;
export const BACKBOARD_SQUARE_RADIUS = 0.05;
export const BACKBOARD_SQUARE_STROKE = 0.04;

// The four piers frame three equal bays. Each scoreboard sits above its hoop.
export const GOAL_PIER_WIDTH = 0.66;
export const GOAL_BAY_PITCH = (2 * COURT.halfWidth - GOAL_PIER_WIDTH) / 3;
export const GOAL_BAY = {
  width: GOAL_BAY_PITCH - GOAL_PIER_WIDTH,
  sill: 4.64,
  head: 10.58,
};
export const RESET_BUTTON_SIZE = { width: 0.8, height: 0.4, depth: 0.1 };
export const RESET_BUTTON_Y = 1.6;
// Looking outside along +Z, the player's left is world +X.
export function windowScreenPosition(
  side: "left" | "right",
): [number, number, number] {
  const paneWidth = (2 * COURT.halfLength) / COURT.windowPanes;
  return [
    COURT.x + (side === "left" ? 1 : -1) * (COURT.halfLength - 1.5 * paneWidth),
    RESET_BUTTON_Y,
    COURT.z + COURT.halfWidth - SCREEN_THICKNESS / 2,
  ];
}

export const SCOREBOARDS = HOOPS.map(({ end }) => {
  const wallX = COURT.x + end * COURT.halfLength;
  const z = COURT.z;
  return {
    end,
    wallX,
    z,
    id: `button:reset:${end}`,
    button: new THREE.Vector3(
      wallX - end * RESET_BUTTON_SIZE.depth,
      RESET_BUTTON_Y,
      // Keep the switch under the display, clear of the hoop support.
      z + GOAL_BAY.width / 4,
    ),
  };
});
