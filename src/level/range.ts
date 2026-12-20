import {
  CONSOLE_Z,
  CONSOLE_WALL,
  LANES,
  RANGE,
  TARGETS,
} from "@/constants/range";
import type { Room } from "./layout";
import { lightTray } from "./fixtures";
import { flutedBand, fluteInset } from "./fluting";
import { mountPlates } from "./plates";

const {
  back,
  entrance,
  firingLine,
  x: center,
  halfWidth,
  ceiling,
  railHeight,
  laneWidth,
} = RANGE;
const length = entrance - back;
const mid = (back + entrance) / 2;

// The same six structural bays carry the side-wall ribs and the light wells.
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
      [at(0.2), panelY, mid],
      s,
      length,
      panelHeight,
    );
    const railBottom = sill - 0.42;
    room.solid(
      "concrete",
      [at(0), railBottom / 2, mid],
      [0.4, railBottom, length],
    );
    room.trim("steel", [at(0.217), 0.055, mid], [0.045, 0.11, length]);
    // Carry the projecting rails and piers back past the inset panel.
    const rear = 0.2 - fluteInset - 0.05;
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
    room.trim("steel", [at(0.37), 5.055, mid], [0.32, 0.078, length]);
    room.trim("warm", [at(0.47), 5.01, mid], [0.1, 0.02, length]);
    for (let z = back + 12; z < entrance; z += 12) {
      room.solid(
        "concrete",
        [at((1 + rear) / 2), ceiling / 2, z],
        [1 - rear, ceiling, 0.95],
      );
      room.trim("steel", [at(1), 0.055, z], [0.04, 0.11, 0.95]);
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
  // Keep a clear view across the lanes above the low concrete returns.
  for (const offset of [-1.5, -0.5, 0.5, 1.5]) {
    const x = center + offset * laneWidth;
    room.solid("concrete", [x, 0.78, firingLine + 0.85], [0.32, 1.56, 2.32]);
    room.trim("obsidian", [x, 1.56, firingLine + 0.85], [0.34, 0.08, 2.36]);
    room.trim("steel", [x, 0.115, firingLine + 2.016], [0.324, 0.23, 0.024]);
    room.trim("orange", [x, 1.367, firingLine + 2.015], [0.32, 0.07, 0.018]);
  }
  for (const x of LANES) {
    const w = laneWidth - 0.32;
    room.solid("concrete", [x, 0.52, firingLine], [w, 1.04, 0.48]);
    room.solid("obsidian", [x, 1.04, firingLine], [w, 0.12, 0.84]);
    room.trim("rubber", [x, 1.103, firingLine], [w - 0.12, 0.016, 0.68]);
    room.trim("steel", [x, 0.944, firingLine + 0.248], [w, 0.084, 0.034]);
    room.trim("warm", [x, 0.927, firingLine + 0.269], [w - 0.4, 0.019, 0.015]);
    room.trim("steel", [x, 0.055, firingLine + 0.22], [w, 0.11, 0.09]);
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

function equipmentStand(room: Room, x: number) {
  const z = RANGE.rackZ;
  room.solid("steel", [x, 0.055, z], [1.66, 0.11, 0.95]);
  room.solid("concrete", [x, 0.46, z], [1.78, 0.7, 1.05]);
  room.solid("obsidian", [x, 0.86, z], [1.86, 0.1, 1.16]);
  room.trim("warm", [x, 0.797, z + 0.53], [1.66, 0.019, 0.018]);
  for (const s of [-1, 1]) {
    const seat = x + s * 0.425;
    room.trim("rubber", [seat, 0.91, z], [0.76, 0.018, 1.04]);
    for (const side of [-1, 1])
      room.trim("aluminum", [seat + side * 0.052, 0.965, z], [0.02, 0.1, 0.28]);
  }
}

function consoleBay(room: Room) {
  const x = CONSOLE_WALL,
    z = CONSOLE_Z;
  room.trim("obsidian", [x + 0.35, 2.7, z], [0.28, 2.46, 5.28]);
  room.trim("cool", [x + 0.46, 3.97, z], [0.14, 0.06, 5.08]);
  room.solid("concrete", [x + 0.61, 0.85, z], [0.82, 1.7, 4.24]);
  room.trim("blue", [x + 1.06, 1.39, z], [0.2, 0.79, 4.26]);
  room.trim("obsidian", [x + 1.09, 0.96, z], [0.32, 0.08, 4.34]);
  room.trim("cool", [x + 1.035, 0.18, z], [0.05, 0.042, 4]);
}

export function fitRange(room: Room) {
  shell(room);
  consoleBay(room);
  firingLineFixtures(room);
  for (const x of LANES) equipmentStand(room, x + RANGE.rackOffset);
  for (const { x, z } of TARGETS) rail(room, x, z);
  mountPlates(room);
}
