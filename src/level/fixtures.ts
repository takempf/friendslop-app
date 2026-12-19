import { LAB } from "@/constants/lab";
import { COURT } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import { courtHeight } from "./court";
import type { Finish, Point, Room } from "./layout";

// All fixtures share local horizontal, vertical and depth axes. Positive depth
// faces the arriving player, so all entrances can use the same parts.
export const gates = {
  court: {
    center: [COURT.x, 0, COURT.entryZ - 0.22],
    width: 7,
    clearance: 5.5,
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
    clearance: 5.5,
    returnHeight: 0.92,
    height: 2.15,
    accent: "green",
    yaw: Math.PI / 2,
    number: "03",
    label: "PHYSICS",
  },
} as const;

export function entryFrame(room: Room, kind: keyof typeof gates) {
  const {
    center: [x, , z],
    width: w,
    clearance: h,
    height,
    accent,
  } = gates[kind];
  const at = (u: number, y: number, d: number): Point =>
    kind === "lab"
      ? [x + d, y, z - u]
      : kind === "court"
        ? [x - u, y, z - d]
        : [x + u, y, z + d];
  const size = (w: number, h: number, d: number): Point =>
    kind === "lab" ? [d, h, w] : [w, h, d];
  function plate(
    finish: Finish,
    u: number,
    y: number,
    d: number,
    a: number,
    b: number,
    c: number,
  ) {
    room.trim(finish, at(u, y, d), size(a, b, c));
  }
  // A slate sign set between two precast returns. Only the reveal is
  // colour-coded, leaving the structural surround continuous with the wall.
  room.solid("steel", at(0, h + height / 2, 0), size(w, height, 0.44));
  plate("concrete", 0, h + height + 0.18, 0.13, w + 1.4, 0.36, 0.64);
  plate("obsidian", 0, h + 0.06, 0, w, 0.12, 0.56);
  plate("cool", 0, h - 0.012, 0, w, 0.04, 0.25);
  plate(accent, 0, h + 0.16, 0.226, w, 0.062, 0.028);
  for (const s of [-1, 1]) {
    const edge = (s * w) / 2;
    plate(
      "concrete",
      edge + s * 0.39,
      (h + height) / 2,
      0.13,
      0.62,
      h + height,
      0.64,
    );
    plate("steel", edge + s * 0.038, h / 2, 0, 0.106, h, 0.68);
    plate(accent, edge + s * 0.061, h / 2, 0.354, 0.12, h, 0.036);
    plate("obsidian", edge + s * 0.39, 0.076, 0.452, 0.62, 0.152, 0.025);
  }
}

// Fields of flush 1.5 m diffusers. The same dimensions drive the
// baked light on the concrete and floor, including the gap between fields.
export const panelBanks = {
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
    centers: [
      [COURT.x - 8.25, COURT.z - 5.25],
      [COURT.x + 8.25, COURT.z - 5.25],
      [COURT.x - 8.25, COURT.z + 5.25],
      [COURT.x + 8.25, COURT.z + 5.25],
    ],
    columns: 10,
    rows: 6,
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
export const panelPitch = 1.5;
export const panelSeam = 0.045;
export function ceilingPanels(room: Room) {
  if (room.zone === "range") return;
  const { centers, columns, rows, height } = panelBanks[room.zone];
  // Overlap the court's beveled lintels so the sky can't leak through the joint.
  const overlap = room.zone === "court" ? 0.08 : 0;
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
      [x, height + 0.2, (minZ + maxZ) / 2],
      [w + 2 * overlap, 0.4, maxZ - minZ],
    );
  }
  for (const [u, v] of centers)
    lightTray(room, u, height + 0.08, v, columns, rows);
}

export function lightTray(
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
  // One continuous face keeps subpixel seams from disappearing between
  // separate panels. Match the emitter and leave the outer reveal intact.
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
