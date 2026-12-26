import { LAB } from "@/constants/lab";
import { COURT, GOAL_BAY } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import { courtHeight } from "./court";
import { wallDepth } from "../architecture/fluting";
import type { Point, Room } from "@/world/summit/layout";

// All fixtures share local horizontal, vertical and depth axes. Positive depth
// faces the arriving player, so all entrances can use the same parts.
export const gates = {
  court: {
    center: [COURT.x, 0, COURT.entryZ - COURT.entryWallDepth / 2],
    width: 7,
    depth: COURT.entryWallDepth,
    ceiling: courtHeight,
    clearance: GOAL_BAY.sill,
    returnHeight: 0.92,
    height: 2.15,
    accent: "orange",
    yaw: Math.PI,
    number: "01",
    label: "COURT",
  },
  range: {
    center: [RANGE.x, 0, RANGE.entrance],
    width: 8.4,
    depth: 0.44,
    ceiling: RANGE.ceiling,
    clearance: 5.5,
    returnHeight: 0.92,
    height: 2.15,
    accent: "blue",
    yaw: 0,
    number: "02",
    label: "RANGE",
  },
  lab: {
    center: [LAB.entrance, 0, LAB.z],
    width: 7.2,
    depth: 0.44,
    ceiling: LAB.ceiling,
    clearance: 5.5,
    returnHeight: 0.92,
    height: 2.15,
    accent: "green",
    yaw: Math.PI / 2,
    number: "03",
    label: "PHYSICS",
  },
} as const;

// Both signs sit on a single slab between the plain concrete jambs.
export function entryHeader(room: Room, kind: keyof typeof gates) {
  const {
    center: [x, , z],
    width,
    depth,
    clearance,
    ceiling,
  } = gates[kind];
  const height = ceiling - clearance;
  const size: Point =
    kind === "lab" ? [depth, height, width] : [width, height, depth];
  const header = room.solid("obsidian", [x, clearance + height / 2, z], size);
  header.roundedEdge = { side: "bottom", faces: "both", radius: 0.02 };
}

// Two square courses between the skirting and the underside of the lights.
export const rangeBase = 0.2;
export const rangePanel = 2.4;
export const rangeStrip = { height: rangeBase + 2 * rangePanel, inset: 0.45 };

// The same footprints drive the ceiling fixtures, area lights and baked spill.
export const panelPitch = 1.5;
export const panelSeam = 0.045;
export const panelBanks = {
  range: {
    centers: [[RANGE.x, (RANGE.entrance + RANGE.back) / 2]],
    columns: 5,
    // Leave three metres of concrete at each end of the continuous diffuser.
    rows: (RANGE.entrance - RANGE.back - 6) / panelPitch,
    height: RANGE.ceiling,
  },
  lab: {
    centers: [
      [(LAB.entrance + LAB.hall) / 2, LAB.z],
      ...Array.from(
        { length: 8 },
        (_, i) =>
          [
            LAB.hall - 6 - 12 * Math.floor(i / 2),
            LAB.z + (i % 2 ? 9 : -9),
          ] as const,
      ),
    ],
    columns: 6,
    rows: 8,
    height: LAB.ceiling,
  },
  court: {
    centers: [[COURT.x, COURT.z]],
    columns: 21,
    rows: 13,
    height: courtHeight,
  },
  atrium: {
    centers: [
      [6, -25],
      [6, -15],
    ],
    columns: 9,
    rows: 5,
    height: 10,
  },
} as const;

// Smooth radial normals keep a narrow highlight on just eight sides.
export function ceilingRod(room: Room, foot: Point, radius = 0.008) {
  const [x, , z] = foot;
  room.taper("aluminum", foot, [x, room.ceiling, z], radius, radius, 8);
}

export const roofDepth = 0.4;

export function ceilingPanels(room: Room) {
  const { centers, columns, rows, height } = panelBanks[room.zone];
  // Carry the court roof over the goal piers to the outer concrete wall.
  const overlap = room.zone === "court" ? wallDepth : 0;
  for (const {
    center: [x, , z],
    size: [w, , d],
  } of room.slabs) {
    // Bury both roof edges inside the shared wall. The lower gallery roof
    // otherwise shows through the concrete beside the court ticker.
    const joint = gates.court.center[2];
    const minZ = room.zone === "court" ? joint : z - d / 2;
    const maxZ = room.zone === "atrium" ? joint : z + d / 2;
    room.solid(
      "concrete",
      [x, height + roofDepth / 2, (minZ + maxZ) / 2],
      [w + 2 * overlap, roofDepth, maxZ - minZ],
    );
  }
  for (const [u, v] of centers)
    lightTray(room, u, height + 0.08, v, columns, rows);
}

function lightTray(
  room: Room,
  x: number,
  y: number,
  z: number,
  columns: number,
  rows: number,
) {
  const w = columns * panelPitch,
    d = rows * panelPitch;
  // Thin dark reveal around the diffusers, cast into the ceiling slab.
  room.trim("steel", [x, y, z], [w + 0.19, 0.23, d + 0.19]);
  for (const side of [-1, 1]) {
    room.trim(
      "concrete",
      [x + side * (w / 2 + 0.19), y - 0.072, z],
      [0.19, 0.136, d + 0.57],
    );
    room.trim(
      "concrete",
      [x, y - 0.072, z + side * (d / 2 + 0.19)],
      [w + 0.19, 0.136, 0.19],
    );
  }
  if (room.zone !== "range") {
    // One shallow collision surface per bank, flush with all diffuser faces.
    room.colliders.push({
      center: [x, y - 0.1, z],
      size: [w + 0.08, 0.08, d + 0.08],
      restitution: 0.5,
    });
  }
  // The shader draws panel seams on a single face lit by one area light.
  const width = w - panelSeam,
    depth = d - panelSeam;
  room.diffusers.push({
    center: [x, y - 0.14, z],
    size: [width, 0, depth],
  });
  room.pieces.push({
    finish: "cool",
    grid: true,
    center: [x, y - 0.12, z],
    size: [width, 0.04, depth],
  });
}
