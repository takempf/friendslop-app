import { CylinderGeometry, TorusGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BOARD_THICKNESS,
  BOARD_Y,
  COURT,
  GOAL_BAY,
  GOAL_PIER_WIDTH,
  RACK_CENTERS,
  RACK_DEPTH,
  RACK_HEIGHT,
  RACK_LINTEL,
  RACK_WIDTH,
  RACK_Z,
  RIM_BOLTS,
  RIM_Y,
  type Hoop,
} from "@/constants/basketball";
import { ballRack } from "./ballRack";
import {
  flutedBand,
  flutedWall,
  fluteInset,
} from "@/world/summit/architecture/fluting";
import type { Finish, Point, Room } from "@/world/summit/layout";

const stoneRadius = 0.02;
export const courtHeight = 12;

// Recess the ball stands into the partition to leave the entire run-off clear.
export function entryWall(room: Room, opening: number) {
  const { x, entryZ, halfLength, entryWallDepth: wall } = COURT;
  const niche = RACK_WIDTH;
  const lintel = RACK_LINTEL;
  const strip = 0.16;
  const inset = 0.005;
  const border = (RACK_DEPTH - strip) / 2;
  const backing = wall - RACK_DEPTH;
  const openingSide = opening / 2;
  const { sill, head } = GOAL_BAY;
  // Bury the bevels in the end piers and floor to seal the outside edges.
  const overlap = 0.04;
  const extent = halfLength + overlap;
  for (const rack of RACK_CENTERS) {
    const left = rack < x ? x - extent : x + openingSide;
    const right = rack < x ? x - openingSide : x + extent;
    // Run the backing continuously to the door so the opening leaves no
    // joints on the atrium side. Only the court-facing layer is recessed.
    const back = room.solid(
      "concrete",
      [(left + right) / 2, courtHeight / 2, entryZ - wall + backing / 2],
      [right - left, courtHeight, backing],
    );
    // Keep the shared cut square so the exposed jamb reads as one pour.
    back.flushZ = 1;
    // The atrium has no recess to set the height of the first two courses.
    back.formHeight = sill / 2;
    for (const [start, end] of [
      [left, rack - niche / 2],
      [rack + niche / 2, right],
    ]) {
      for (const [bottom, top] of [
        [-overlap, sill],
        [head, courtHeight],
      ]) {
        const face = room.solid(
          "concrete",
          [(start + end) / 2, (bottom + top) / 2, RACK_Z],
          [end - start, top - bottom, RACK_DEPTH],
        );
        face.flushZ = -1;
      }
      // The corner piers close the ends of the recess. Stop the ribbed
      // face at their inside edges and keep the backing clear of the atrium.
      const from = Math.max(start, x - halfLength);
      const to = Math.min(end, x + halfLength);
      const mid = (from + to) / 2;
      const panel = flutedBand(
        room,
        [entryZ, (sill + head) / 2, mid],
        -1,
        to - from,
        head - sill,
        "z",
        RACK_DEPTH,
      );
      panel(mid, to - from);
    }
    room.trim(
      "obsidian",
      [rack, (lintel + RACK_HEIGHT) / 2, entryZ - RACK_DEPTH + 0.005],
      [niche, lintel - RACK_HEIGHT, 0.01],
    );
    // Round the exposed lip independently of the shallow diffuser recess.
    for (const side of [-1, 1]) {
      const stone = room.solid(
        "obsidian",
        [
          rack,
          (lintel + courtHeight) / 2,
          RACK_Z + (side * (strip + border)) / 2,
        ],
        [niche, courtHeight - lintel, border],
      );
      stone.roundedEdge = {
        side: "bottom",
        faces: "front",
        radius: side > 0 ? stoneRadius : inset,
      };
    }
    const lamp = lintel + inset;
    const topOfLamp = lamp + 0.01;
    room.solid(
      "obsidian",
      [rack, (topOfLamp + courtHeight) / 2, RACK_Z],
      [niche, courtHeight - topOfLamp, strip],
    );
    room.solid(
      "warm",
      [rack, (lamp + topOfLamp) / 2, RACK_Z],
      [niche, topOfLamp - lamp, strip],
    );
    room.solidMesh("obsidian", ballRack(rack));
  }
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
  flutedWall(room, {
    axis: "x",
    face: COURT.x + end * COURT.halfLength,
    end,
    mid: COURT.z,
    span: 2 * COURT.halfWidth,
    bays: 3,
    pier: GOAL_PIER_WIDTH,
    sill: GOAL_BAY.sill,
    head: GOAL_BAY.head,
    startInset: fluteInset,
  });
  goalSupport(room, hoop);
}
