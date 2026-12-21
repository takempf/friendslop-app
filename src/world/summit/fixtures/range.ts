import {
  impactBay,
  impactPanels,
  LANES,
  RANGE,
  RANGE_DESK,
  TARGETS,
} from "@/constants/range";
import { RANGE_STANDS } from "@/constants/weaponStands";
import { weaponStands } from "./weaponStands";
import { controlDesk } from "./controlDesk";
import type { Room } from "@/world/summit/layout";
import { gates, lightTray, rangeBase, rangeStrip } from "./fixtures";
import { flutedBand, fluteInset } from "@/world/summit/architecture/fluting";
import { mountPlates } from "@/world/summit/plates";

const {
  back,
  entrance,
  firingLine,
  x: center,
  halfWidth,
  wallInset,
  pierInset,
  ceiling,
  railHeight,
  laneWidth,
} = RANGE;
const length = entrance - back;
const mid = (back + entrance) / 2;
const pierWidth = 0.95;

// Butt the returns into the long runs so the ledges don't overlap.
function baseboards(room: Room, at: (inset: number) => number, side: number) {
  const depth = 0.065;
  const wall = wallInset + depth;
  const end = entrance - gates.range.depth / 2;
  const span = halfWidth - wall - gates.range.width / 2;
  function board(x: number, z: number, w: number, d: number, facing: number) {
    room.pieces.push({
      finish: "steel",
      baseboard: facing,
      center: [at(x), rangeBase / 2, z],
      size: [w, rangeBase, d],
    });
  }
  board(wall - depth / 2, mid, depth, length, -side);
  board(wall + span / 2, end - depth / 2, span, depth, -1);
  for (let z = back + 12; z < entrance; z += 12) {
    board(pierInset + depth / 2, z, depth, pierWidth + 2 * depth, -side);
    for (const sign of [-1, 1])
      board(
        (pierInset + wall) / 2,
        z + (sign * (pierWidth + depth)) / 2,
        pierInset - wall,
        depth,
        sign,
      );
  }
}

// The same 12 m structural bays carry the side-wall ribs and the light wells.
function shell(room: Room) {
  room.solid(
    "concrete",
    [center, ceiling + 0.2, mid],
    [halfWidth * 2, 0.4, length],
  );
  for (const s of [-1, 1] as const) {
    const at = (d: number) => center + s * (halfWidth - d);
    const sill = 5.51;
    const head = 9.84;
    const panelY = (sill + head) / 2;
    const panelHeight = head - sill;
    const panel = flutedBand(
      room,
      [at(wallInset), panelY, mid],
      s,
      length,
      panelHeight,
    );
    const railBottom = sill - 0.42;
    const { height, inset } = rangeStrip;
    room.solid(
      "concrete",
      [at(0), height / 2, mid],
      [2 * wallInset, height, length],
    );
    baseboards(room, at, s);
    // Carry the projecting rails and piers back past the inset panel.
    const rear = wallInset - fluteInset - 0.05;
    room.solid(
      "concrete",
      [at(0.25), (head + ceiling) / 2, mid],
      [0.9, ceiling - head, length],
    );
    room.solid(
      "concrete",
      [at(0.185), (sill + railBottom) / 2, mid],
      [0.77, 0.42, length],
    );
    // The housing closes the wall above the last panel. Only the underside
    // of the inset diffuser is luminous, just clear of the steel.
    room.solid(
      "steel",
      [at(0.165), (railBottom + height) / 2, mid],
      [0.73, railBottom - height, length],
    );
    room.trim("warm", [at(inset), height - 0.002, mid], [0.1, 0, length]);
    for (let z = back + 12; z < entrance; z += 12) {
      room.solid(
        "concrete",
        [at((pierInset + rear) / 2), ceiling / 2, z],
        [pierInset - rear, ceiling, pierWidth],
      );
    }
    for (const z of [back + 0.175, entrance - 0.175])
      room.solid("concrete", [at(0), panelY, z], [0.4, panelHeight, 0.35]);
    for (let z = back + 6; z < entrance; z += 12) panel(z, 11.3, 72);
  }
  for (let z = back + 6; z < entrance; z += 12) {
    // Broad, flush fields of light leave strips of uninterrupted soffit.
    for (const s of [-1, 1])
      lightTray(
        room,
        center + s * 5.5,
        ceiling + 0.075,
        z,
        6,
        z > firingLine ? 6 : 3,
      );
  }
  room.solid(
    "concrete",
    [center, ceiling / 2, back],
    [2 * halfWidth, ceiling, 0.6],
  );
  // One recessed dark field behind the white targets, with sloped catch fins.
  room.solid(
    "rubber",
    [center, 3.35, back + 0.55],
    [2 * halfWidth - 1, 6.7, 0.5],
  );
  for (const x of LANES) {
    for (let j = 0; j < 10; j++) {
      const y = 0.2 + j * 0.62;
      room.beam(
        "obsidian",
        [x, y, back + 0.8],
        [x, y + 0.61, back + 1.03],
        laneWidth - 0.05,
        0.075,
      );
    }
    room.trim("cool", [x, 6.54, back + 0.88], [laneWidth - 0.12, 0.065, 0.18]);
  }
  room.solid(
    "concrete",
    [center, 0.21, back + 0.91],
    [2 * halfWidth - 1, 0.42, 0.65],
  );
}

function rail(room: Room, x: number, z: number) {
  for (const s of [-1, 1]) {
    const u = z + s * 2.33;
    room.trim(
      "steel",
      [x, (ceiling + railHeight) / 2, u],
      [0.075, ceiling - railHeight, 0.075],
    );
    room.trim("aluminum", [x, ceiling - 0.12, u], [0.33, 0.24, 0.33]);
    room.trim("steel", [x, railHeight + 0.12, u], [0.28, 0.32, 0.24]);
  }
  room.trim("steel", [x, railHeight + 0.1, z], [0.19, 0.2, 4.8]);
  room.trim("aluminum", [x, railHeight, z], [0.26, 0.05, 4.75]);
}

function firingLineFixtures(room: Room) {
  const thickness = 0.32;
  const depth = 0.84;
  const dividerDepth = 2.44;
  const radius = 0.035;
  // Align the downrange faces and butt each counter into its dividers.
  for (const offset of [-1.5, -0.5, 0.5, 1.5]) {
    const x = center + offset * laneWidth;
    const divider = room.solid(
      "obsidian",
      [x, 0.8, firingLine + (dividerDepth - depth) / 2],
      [thickness, 1.6, dividerDepth],
    );
    divider.roundedEdge = { side: "top", faces: "all", radius };
  }
  for (const x of LANES) {
    const counter = room.solid(
      "obsidian",
      [x, 0.55, firingLine],
      [laneWidth - thickness, 1.1, depth],
    );
    counter.roundedEdge = { side: "top", faces: "both", radius };

    // Suspended lane signs.
    for (const s of [-1, 1])
      room.trim(
        "steel",
        [x + 1.49 * s, (ceiling + 4.32) / 2, firingLine],
        [0.045, ceiling - 4.32, 0.045],
      );
    room.trim("obsidian", [x, 4.05, firingLine], [3.26, 0.64, 0.2]);
    room.trim("cool", [x, 3.72, firingLine], [2.94, 0.034, 0.13]);
  }
}

// Reusable sample faces sit proud of the steel backstop so shots near
// the perimeter can clip and fold around the exposed edges.
export function materialSamples(room: Room) {
  const { face, y, z, width, height, pitch } = impactBay;
  const span = pitch * impactPanels.length;
  room.solid("steel", [face + 0.28, 1.72, z], [0.18, 2.64, span]);
  for (const side of [-1, 1])
    room.solid(
      "steel",
      [face + 0.095, 1.5, z + side * (span / 2 - 0.025)],
      [0.19, 2.21, 0.05],
    );
  room.solid("steel", [face + 0.095, 2.81, z], [0.19, 0.41, span]);
  room.trim("orange", [face - 0.003, 2.62, z], [0.01, 0.025, span]);
  for (const panel of impactPanels) {
    const at = panel.z;
    if (panel.surface === "glass") {
      room.windows(
        "x",
        face,
        at - width / 2,
        at + width / 2,
        height,
        1,
        y - height / 2,
      );
      // Visible rails behind the clear pane give it depth at an angle.
      room.trim("enamel", [face + 0.18, y, at], [0.02, height, width]);
      for (const side of [-1, 1]) {
        const railY = y + side * 0.77;
        room.trim("steel", [face + 0.1, railY, at], [0.14, 0.055, width]);
        for (const end of [-1, 1]) {
          const pinZ = at + end * (width / 2 - 0.105);
          room.taper(
            "aluminum",
            [face - 0.015, railY, pinZ],
            [face + 0.04, railY, pinZ],
            0.035,
            0.035,
            12,
          );
        }
      }
    } else {
      room.solid(panel.surface, [face + 0.095, y, at], [0.19, height, width]);
    }
    room.trim("aluminum", [face + 0.035, 0.59, at], [0.31, 0.08, width]);
  }
}

export function fitRange(room: Room) {
  shell(room);
  materialSamples(room);
  controlDesk(room, RANGE_DESK);
  firingLineFixtures(room);
  weaponStands(room, RANGE_STANDS);
  for (const { x, z } of TARGETS) rail(room, x, z);
  mountPlates(room);
}
