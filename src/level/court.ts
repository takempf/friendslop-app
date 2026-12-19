import { CylinderGeometry, TorusGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BOARD_THICKNESS,
  BOARD_Y,
  COURT,
  GOAL_BAY_PITCH,
  GOAL_PIER_WIDTH,
  RACK_CENTERS,
  RACK_HEIGHT,
  RACK_Z,
  RIM_BOLTS,
  RIM_Y,
  type Hoop,
} from "@/constants/basketball";
import type { Finish, Point, Room } from "./layout";

const relief = 0.09;
export const courtHeight = 12;
// The lab backs onto the west end. Only the span east of the atrium is open.
export const entryWindowStart = COURT.x + 8;

// Recess the ball stands into the partition to leave the entire run-off clear.
export function entryWall(room: Room, opening: number, top: number) {
  const { x, entryZ, halfLength } = COURT;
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
    panel(rack < x ? x - halfLength : x + openingSide, left, 0, top);
    panel(right, rack < x ? x - openingSide : entryWindowStart, 0, top);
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
  panel(x - halfLength, entryWindowStart, top, courtHeight - top);
}

function boardMount(room: Room, { end, faceX, rim }: Hoop) {
  const at = (d: number, y = BOARD_Y, across = 0): Point => [
    faceX + end * (BOARD_THICKNESS + d),
    y,
    rim.z + across,
  ];
  function nut(d: number, y: number, across: number) {
    room.taper(
      "steel",
      at(d, y, across),
      at(d + 0.002, y, across),
      0.014,
      0.014,
      12,
    );
    room.taper(
      "aluminum",
      at(d + 0.002, y, across),
      at(d + 0.011, y, across),
      0.009,
      0.008,
      6,
    );
  }

  // Spread the post load across two channels. The bottom of the spine backs
  // the four through-bolts from the rim, just clear of the perimeter seal.
  for (const side of [-1, 1]) {
    const y = BOARD_Y + side * 0.26;
    room.trim("steel", at(0.014, y), [0.028, 0.072, 1.47]);
    room.trim("steel", at(0.033, y), [0.01, 0.045, 1.42]);
    for (const z of [-0.675, 0.675]) nut(0.038, y, z);
  }
  room.trim("steel", at(0.024, BOARD_Y - 0.109), [0.048, 0.756, 0.22]);
  for (const { height, across } of RIM_BOLTS)
    nut(0.048, RIM_Y + height, across);
  room.trim("steel", at(0.08), [0.064, 0.366, 0.366]);
  for (const y of [-0.144, 0.144])
    for (const z of [-0.144, 0.144]) nut(0.112, BOARD_Y + y, z);

  // Flared socket, machined shoulder and a fine circumferential weld.
  room.taper("steel", at(0.112), at(0.168), 0.157, 0.116, 32);
  room.taper("steel", at(0.168), at(0.236), 0.116, 0.116, 32);
  room.taper("aluminum", at(0.236), at(0.244), 0.113, 0.106, 32);
  room.taper("steel", at(0.992), at(1.008), 0.103, 0.103, 24);
}

function postBase(room: Room, x: number, z: number) {
  const collar = (
    finish: Finish,
    bottom: number,
    top: number,
    base: number,
    tip: number,
  ) => room.taper(finish, [x, bottom, z], [x, top, z], base, tip, 40);
  collar("steel", 0, 0.01, 0.188, 0.188);
  collar("steel", 0.01, 0.034, 0.203, 0.199);
  collar("steel", 0.034, 0.083, 0.14, 0.114);
  collar("steel", 0.083, 0.195, 0.114, 0.114);
  collar("aluminum", 0.195, 0.201, 0.113, 0.108);
  collar("steel", 0.201, 0.21, 0.108, 0.1);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const at = (h: number): Point => [
      x + 0.168 * Math.cos(a),
      h,
      z + 0.168 * Math.sin(a),
    ];
    room.taper("steel", at(0.034), at(0.037), 0.019, 0.019, 12);
    room.taper("aluminum", at(0.037), at(0.05), 0.013, 0.012, 6);
    room.taper("steel", at(0.05), at(0.054), 0.007, 0.006, 10);
  }
}

function goalSupport(room: Room, hoop: Hoop) {
  const { end, faceX, rim } = hoop;
  const radius = 0.1;
  const run = 1;
  const bend = 0.55;
  const rise = BOARD_Y - bend;
  const back = faceX + end * BOARD_THICKNESS;
  const post = back + end * (run + bend);
  const sides = 24;

  // Build in the +X direction. The open cylinder ends meet the quarter
  // torus tangentially, with matching rings and no internal collision caps.
  const pipe = mergeGeometries([
    new CylinderGeometry(radius, radius, run, sides, 2, true)
      .rotateZ(-Math.PI / 2)
      .translate(run / 2, BOARD_Y, 0),
    new TorusGeometry(bend, radius, sides, 16, Math.PI / 2).translate(
      run,
      rise,
      0,
    ),
    new CylinderGeometry(radius, radius, rise, sides, 4, true).translate(
      run + bend,
      rise / 2,
      0,
    ),
  ]);
  if (end === -1) pipe.rotateY(Math.PI);
  room.solidMesh("steel", pipe.translate(back, 0, rim.z));
  room.taper(
    "steel",
    [post, rise - 0.008, rim.z],
    [post, rise + 0.008, rim.z],
    0.103,
    0.103,
    sides,
  );
  boardMount(room, hoop);
  postBase(room, post, rim.z);
}

export function goalWall(room: Room, hoop: Hoop) {
  const { end } = hoop;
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
  goalSupport(room, hoop);
}
