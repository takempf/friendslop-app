import {
  BOARD_THICKNESS,
  BOARD_Y,
  COURT,
  GOAL_BAY_PITCH,
  GOAL_PIER_WIDTH,
  RACK_CENTERS,
  RACK_HEIGHT,
  RACK_Z,
  type Hoop,
} from "@/constants/basketball";
import type { Room } from "./layout";

const relief = 0.09;
export const courtHeight = 12;
export const entranceHalfSpan = 8; // Shared wall with the 16 m wide atrium.

// Recess the ball stands into the partition to leave the entire run-off clear.
export function entryWall(room: Room, opening: number, top: number) {
  const { x, entryZ } = COURT;
  const niche = 1.56;
  const lintel = 2.1;
  const openingSide = opening / 2;
  const panel = (left: number, right: number, bottom: number, height: number) =>
    room.solid(
      "concrete",
      [(left + right) / 2, bottom + height / 2, entryZ - 0.22],
      [right - left, height, 0.44],
    );
  for (const rack of RACK_CENTERS) {
    const left = rack - niche / 2;
    const right = rack + niche / 2;
    panel(rack < x ? x - entranceHalfSpan : x + openingSide, left, 0, top);
    panel(right, rack < x ? x - openingSide : x + entranceHalfSpan, 0, top);
    panel(left, right, lintel, top - lintel);
    room.solid(
      "concrete",
      [rack, lintel / 2, entryZ - 0.41],
      [niche, lintel, 0.06],
    );
    room.trim(
      "steel",
      [rack, (lintel + RACK_HEIGHT) / 2, entryZ - 0.375],
      [niche, lintel - RACK_HEIGHT, 0.01],
    );
    room.trim(
      "warm",
      [rack, lintel - 0.016, entryZ - 0.2],
      [1.24, 0.032, 0.09],
    );
    room.solid(
      "obsidian",
      [rack, RACK_HEIGHT / 2, RACK_Z],
      [1.32, RACK_HEIGHT, 0.38],
    );
  }
  panel(x - entranceHalfSpan, x + entranceHalfSpan, top, courtHeight - top);
}

export function goalWall(room: Room, { end, faceX }: Hoop) {
  // Depth runs outwards from the edge of the maple floor at either baseline.
  const wall = COURT.x + end * COURT.halfLength;
  const depth = (d: number) => wall + end * d;
  const span = 2 * COURT.halfWidth;
  const pitch = GOAL_BAY_PITCH;
  const pier = GOAL_PIER_WIDTH;
  const width = pitch - pier;
  room.trim(
    "concrete",
    [depth(relief + 0.2), courtHeight / 2, COURT.z],
    [0.36, courtHeight, span],
  );
  // A single smooth collision plane bridges the grooves and panel joints.
  room.colliders.push({
    center: [depth(0.2), courtHeight / 2, COURT.z],
    size: [0.4, courtHeight, span],
    restitution: 0.5,
  });
  for (let i = 0; i <= 3; i++) {
    const z = COURT.z + (i - 1.5) * pitch;
    room.trim(
      "concrete",
      [depth(0.19), courtHeight / 2, z],
      [0.38, courtHeight, pier],
    );
  }
  for (const bay of [-1, 0, 1]) {
    const z = COURT.z + bay * pitch;
    for (const side of [-1, 1]) {
      for (const y of [1.145, 3.435]) {
        room.trim(
          "concrete",
          [depth(0.06), y, z + (side * width) / 4],
          [0.12, 2.278, width / 2 - 0.012],
        );
      }
    }
    room.trim("steel", [depth(0.028), 0.072, z], [0.064, 0.144, width]);
    const lintel = courtHeight - 10.64;
    room.trim(
      "concrete",
      [depth(0.09), courtHeight - lintel / 2, z],
      [0.18, lintel, width],
    );
    room.pieces.push({
      finish: "concrete",
      center: [depth(relief / 2), 7.61, z],
      size: [relief, 5.94, width],
      flutes: 44,
      end,
    });
  }
  const back = faceX + end * BOARD_THICKNESS;
  room.solid(
    "steel",
    [(wall + back) / 2, BOARD_Y, COURT.z],
    [Math.abs(wall - back), 0.24, 0.19],
  );
  room.trim("aluminum", [depth(-0.027), BOARD_Y, COURT.z], [0.054, 0.42, 0.34]);
  room.trim("steel", [back + end * 0.03, BOARD_Y, COURT.z], [0.06, 0.39, 0.49]);

  if (end === -1) {
    // Service hatch opposite the scoreboard.
    const z = COURT.z + pitch;
    room.trim("steel", [depth(-0.032), 2.4, z], [0.06, 4.78, 2.28]);
    for (const s of [-1, 1]) {
      room.trim(
        "enamel",
        [depth(-0.092), 2.46, z + s * 0.54],
        [0.06, 4.46, 1.045],
      );
      room.trim(
        "steel",
        [depth(-0.16), 1.75, z + s * 0.13],
        [0.12, 0.58, 0.055],
      );
      room.trim(
        "orange",
        [depth(-0.132), 2.63, z + s * 0.54],
        [0.04, 0.16, 1.045],
      );
    }
    room.trim("warm", [depth(-0.09), 4.89, z], [0.21, 0.09, 2.23]);
  }
}
