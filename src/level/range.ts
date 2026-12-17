import {
  CONSOLE_X,
  CONSOLE_WALL,
  LANES,
  RANGE,
  TARGETS,
} from "@/constants/range";
import type { Room } from "./layout";
import { lightTray } from "./fixtures";
import { mountPlates } from "./plates";

const {
  back,
  entrance,
  firingLine,
  z: center,
  halfWidth,
  ceiling,
  railHeight,
  laneWidth,
} = RANGE;
const length = firingLine - back;
const run = (back + firingLine) / 2;
const bay = CONSOLE_X;

function backstop(room: Room) {
  // A single vertical collision face behind three banks of overlapping baffles.
  room.solid(
    "rubber",
    [back, ceiling / 2, center],
    [0.6, ceiling, halfWidth * 2],
  );
  for (const z of LANES) {
    room.trim("obsidian", [back + 0.32, 2.8, z], [0.14, 5.6, laneWidth - 0.14]);
    for (let i = 0; i < 10; i++) {
      const y = 0.24 + i * 0.5;
      room.beam(
        "rubber",
        [back + 0.4, y, z],
        [back + 0.68, y + 0.53, z],
        0.09,
        laneWidth - 0.22,
      );
      room.trim(
        "steel",
        [back + 0.66, y + 0.51, z],
        [0.09, 0.04, laneWidth - 0.22],
      );
    }
    room.trim("blue", [back + 0.56, 5.53, z], [0.6, 0.57, laneWidth - 0.08]);
    room.trim("cool", [back + 0.86, 5.27, z], [0.06, 0.06, laneWidth - 0.28]);
  }
  room.solid(
    "steel",
    [back + 0.58, 0.2, center],
    [0.64, 0.4, halfWidth * 2 - 0.5],
  );
}

function acousticWall(room: Room, side: number) {
  const wall = center + side * halfWidth;
  const at = (depth: number) => wall - side * depth;
  room.solid("steel", [run, ceiling / 2, wall], [length, ceiling, 0.4]);
  room.trim("obsidian", [run, 0.21, at(0.25)], [length, 0.42, 0.2]);
  for (let x = back + 2; x < firingLine; x += 4) {
    room.trim("rubber", [x, 1.47, at(0.22)], [3.94, 2.08, 0.16]);
    room.trim("blue", [x, 2.8, at(0.25)], [3.94, 0.56, 0.17]);
    room.trim("cool", [x, 2.48, at(0.31)], [3.8, 0.055, 0.075]);
    room.trim("stone", [x, 4.77, at(0.2)], [3.94, 3.33, 0.15]);
    // Deep acoustic blades break up the long upper wall.
    for (let j = 0; j < 8; j++) {
      const u = x - 1.75 + j * 0.5;
      room.beam("steel", [u, 3.45, at(0.3)], [u, 5.95, at(0.3)], 0.09, 0.2);
    }
    room.trim(
      "aluminum",
      [x + 1.98, ceiling / 2, at(0.31)],
      [0.04, ceiling, 0.12],
    );
  }
}

function rail(room: Room, x: number, z: number) {
  // Separate two-axis carriages. Bind each track to the ceiling at both ends.
  for (const s of [-1, 1]) {
    const u = x + s * 2.33;
    room.trim(
      "steel",
      [u, (ceiling + railHeight) / 2, z],
      [0.13, ceiling - railHeight, 0.19],
    );
    room.trim("aluminum", [u, ceiling - 0.14, z], [0.42, 0.29, 0.46]);
    room.trim("blue", [u, railHeight + 0.16, z], [0.33, 0.42, 0.38]);
    room.trim("warm", [u + 0.17, railHeight + 0.16, z], [0.02, 0.09, 0.24]);
  }
  room.trim("steel", [x, railHeight + 0.11, z], [4.8, 0.22, 0.23]);
  room.trim("aluminum", [x, railHeight, z], [4.75, 0.06, 0.3]);
}

function firingBooth(room: Room, z: number) {
  const x = firingLine;
  const w = laneWidth - 0.22;
  room.solid("steel", [x, 0.5, z], [0.5, 1, w]);
  room.solid("aluminum", [x, 1.05, z], [0.8, 0.1, w]);
  room.trim("rubber", [x, 1.1, z], [0.74, 0.025, w - 0.08]);
  room.trim("orange", [x - 0.31, 1.114, z], [0.035, 0.005, w - 0.18]);
  for (const s of [-1, 1]) {
    const edge = z + s * (w / 2 - 0.22);
    room.trim("obsidian", [x, 1.117, edge], [0.5, 0.016, 0.3]);
    for (let i = 0; i < 5; i++)
      room.trim(
        "steel",
        [x - 0.16 + i * 0.08, 1.128, edge],
        [0.024, 0.008, 0.23],
      );
  }
  room.trim("blue", [x + 0.25, 0.59, z], [0.08, 0.75, w - 0.04]);
  room.trim("cool", [x + 0.3, 0.87, z], [0.04, 0.032, w - 0.16]);
  room.trim("obsidian", [x + 0.26, 0.12, z], [0.16, 0.24, w]);
  for (const s of [-1, 1]) {
    const v = z + s * (w / 2 - 0.43);
    room.trim("steel", [x + 0.31, 0.54, v], [0.12, 0.41, 0.67]);
    for (let i = 0; i < 4; i++)
      room.trim(
        "aluminum",
        [x + 0.37, 0.44 + i * 0.065, v],
        [0.025, 0.023, 0.49],
      );
  }
  room.trim("blue", [x, 3.5, z], [0.34, 0.66, w + 0.16]);
  room.trim("cool", [x + 0.04, 3.17, z], [0.18, 0.04, w - 0.18]);
  lightTray(room, bay, ceiling + 0.075, z, 5.6, 3.4, 4, 3);
  for (let u = back + 2; u < firingLine; u += 4)
    lightTray(room, u, ceiling + 0.074, z, 1.38, 3.72, 1, 3);
}

function divider(room: Room, z: number) {
  room.solid("steel", [-8.86, 1.63, z], [2.76, 3.26, 0.2]);
  room.trim("blue", [-7.46, 1.65, z], [0.16, 3.3, 0.3]);
  room.trim("cool", [-7.37, 2.41, z], [0.025, 1.38, 0.07]);
  room.trim("steel", [firingLine, 3.5, z], [0.45, 0.72, 0.35]);
  room.trim("aluminum", [firingLine, 5.08, z], [0.17, 2.65, 0.17]);
  room.trim("steel", [run, ceiling - 0.16, z], [length, 0.33, 0.24]);
  for (const s of [-1, 1]) {
    room.trim("stone", [-8.86, 1.91, z + s * 0.105], [2.57, 2.54, 0.085]);
    room.trim("blue", [-8.86, 0.45, z + s * 0.105], [2.57, 0.34, 0.085]);
    room.trim("aluminum", [-8.86, 1.19, z + s * 0.15], [2.57, 0.08, 0.04]);
  }
}

function equipmentStand(room: Room, z: number) {
  const x = RANGE.rackX;
  room.solid("obsidian", [x, 0.12, z], [1.74, 0.24, 0.96]);
  room.solid("steel", [x, 0.47, z], [1.57, 0.59, 0.81]);
  room.solid("aluminum", [x, 0.84, z], [1.92, 0.14, 1.14]);
  room.trim("blue", [x, 0.74, z], [1.66, 0.12, 0.87]);
  room.trim("cool", [x, 0.28, z], [1.61, 0.038, 0.842]);
  for (const side of [-1, 1]) {
    room.trim("rubber", [x + side * 0.425, 0.91, z], [0.76, 0.018, 1.04]);
    const seat = x + side * 0.425;
    room.trim("steel", [seat, 0.93, z - 0.03], [0.22, 0.04, 0.51]);
    for (const s of [-1, 1]) {
      room.trim(
        "aluminum",
        [seat + s * 0.072, 1, z - 0.107],
        [0.033, 0.14, 0.083],
      );
      room.trim(
        "blue",
        [seat + s * 0.072, 1.065, z - 0.107],
        [0.036, 0.028, 0.088],
      );
      room.trim("cool", [seat + s * 0.31, 0.922, z], [0.008, 0.006, 0.86]);
    }
  }
}

function consoleBay(room: Room) {
  const z = CONSOLE_WALL;
  room.solid(
    "stone",
    [bay, ceiling / 2, z],
    [entrance - firingLine, ceiling, 0.4],
  );
  room.trim("blue", [bay, 2.45, z - 0.22], [7.38, 4.9, 0.12]);
  room.trim("steel", [bay, 2.7, z - 0.3], [5.18, 2.35, 0.16]);
  room.trim("cool", [bay, 3.98, z - 0.29], [5.18, 0.066, 0.12]);
  room.solid("steel", [bay, 0.83, z - 0.61], [4.15, 1.66, 0.82]);
  room.trim("blue", [bay, 1.38, z - 1.02], [4.22, 0.74, 0.1]);
  room.trim("cool", [bay, 0.21, z - 1.02], [3.95, 0.05, 0.055]);
  room.trim("aluminum", [bay, 0.96, z - 1.08], [4.27, 0.09, 0.21]);
  for (const s of [-1, 1]) {
    room.trim("steel", [bay + 3.15 * s, 2.45, z - 0.29], [0.59, 4.9, 0.15]);
    for (let i = 0; i < 9; i++)
      room.trim(
        "aluminum",
        [bay + 3.15 * s, 2.13 + i * 0.14, z - 0.38],
        [0.47, 0.046, 0.065],
      );
  }
}

export function fitRange(room: Room) {
  room.solid(
    "steel",
    [(entrance + back) / 2, ceiling + 0.2, center],
    [entrance - back, 0.4, 2 * halfWidth],
  );
  for (const side of [-1, 1]) acousticWall(room, side);
  room.windows("z", center - halfWidth, firingLine, entrance, ceiling, 4);
  backstop(room);
  consoleBay(room);
  for (const lane of LANES) {
    equipmentStand(room, lane);
    firingBooth(room, lane);
  }
  for (const offset of [-1.5, -0.5, 0.5, 1.5])
    divider(room, center + offset * laneWidth);
  for (const { x, z } of TARGETS) rail(room, x, z);
  mountPlates(room);
}
