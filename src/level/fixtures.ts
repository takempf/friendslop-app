import { COURT } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import { courtHeight } from "./court";
import type { Finish, Point, Room } from "./layout";

// All fixtures share local horizontal, vertical and depth axes. Positive depth
// faces the arriving player, so the two entrances can use the same parts.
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
    center: [RANGE.entrance, 0, RANGE.z],
    width: 5.6,
    clearance: 3.5,
    returnHeight: 0.54,
    height: 2.15,
    accent: "blue",
    yaw: Math.PI / 2,
    number: "02",
    label: "RANGE",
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
    kind === "court" ? [x - u, y, z - d] : [x + d, y, z - u];
  const size = (a: number, b: number, c: number): Point =>
    kind === "court" ? [a, b, c] : [c, b, a];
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
  room.solid(accent, at(0, h + height / 2, 0), size(w, height, 0.44));
  plate("steel", 0, h + height, 0.07, w + 1.48, 0.13, 0.52);
  plate("enamel", 0, h + height + 0.12, 0.28, w + 1.6, 0.16, 0.55);
  plate("steel", 0, h + 0.06, 0, w, 0.12, 0.55);
  plate("cool", 0, h - 0.012, 0, w, 0.04, 0.32);
  // Recessed jambs, threshold lights and kick plates.
  for (const s of [-1, 1]) {
    const edge = (s * w) / 2;
    plate(
      accent,
      edge + s * 0.34,
      (h + height) / 2,
      0.17,
      0.68,
      h + height,
      0.24,
    );
    plate("steel", edge + s * 0.05, h / 2, 0, 0.11, h, 0.63);
    plate("cool", edge + s * 0.08, h / 2, 0.33, 0.04, h - 0.64, 0.035);
    plate(
      "enamel",
      edge + s * 0.74,
      (h + height) / 2,
      0.05,
      0.11,
      h + height,
      0.56,
    );
    plate("steel", edge + s * 0.34, 0.13, 0.22, 0.68, 0.26, 0.23);
    for (let i = 0; i < 3; i++)
      plate("steel", edge + s * 0.46, 0.54 + i * 0.13, 0.3, 0.24, 0.045, 0.04);
    for (let i = 0; i < 4; i++)
      plate(
        "aluminum",
        edge + s * 0.38,
        (h * (i + 1)) / 5,
        0.3,
        0.58,
        0.012,
        0.02,
      );
  }
}

// Fields of flush 1.5 m diffusers. The same dimensions drive the
// baked light on the concrete and floor, including the gap between fields.
export const panelBanks = {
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
export function ceilingPanels(room: Room) {
  if (room.zone === "range") return;
  const { centers, columns, rows, height } = panelBanks[room.zone];
  const {
    center: [x, , z],
    size: [w, , d],
  } = room.floor;
  room.solid("concrete", [x, height + 0.2, z], [w, 0.4, d]);
  for (const [u, v] of centers)
    lightTray(
      room,
      u,
      height + 0.08,
      v,
      columns * panelPitch,
      rows * panelPitch,
      columns,
      rows,
    );
}

export function lightTray(
  room: Room,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  columns: number,
  rows: number,
) {
  room.trim(
    room.zone === "range" ? "steel" : "aluminum",
    [x, y, z],
    [w + 0.08, 0.23, d + 0.08],
  );
  if (room.zone !== "range") {
    // One shallow collision surface per bank, flush with all diffuser faces.
    room.colliders.push({
      center: [x, y - 0.1, z],
      size: [w + 0.08, 0.08, d + 0.08],
      restitution: 0.5,
    });
  }
  const dx = w / columns,
    dz = d / rows;
  for (let i = 0; i < columns; i++)
    for (let j = 0; j < rows; j++) {
      room.trim(
        "cool",
        [x - w / 2 + (i + 0.5) * dx, y - 0.12, z - d / 2 + (j + 0.5) * dz],
        [dx - 0.045, 0.04, dz - 0.045],
      );
    }
}

export function windowBench(room: Room, x: number) {
  const z = -28.88;
  room.solid("steel", [x, 0.14, z], [4.24, 0.28, 0.62]);
  room.solid("enamel", [x, 0.36, z], [4.8, 0.16, 0.92]);
  room.trim("cool", [x, 0.25, z + 0.32], [4.12, 0.035, 0.024]);
  for (const s of [-1, 1]) {
    // Paired cantilevered seats share a low central table.
    for (const dx of [0.84, 1.82]) {
      const u = x + s * dx;
      room.trim("blue", [u, 0.496, z + 0.035], [0.95, 0.12, 0.79]);
      room.beam("blue", [u, 0.53, z - 0.29], [u, 1.1, z - 0.43], 0.95, 0.13);
      room.beam(
        "aluminum",
        [u, 0.41, z - 0.38],
        [u, 1.03, z - 0.51],
        0.08,
        0.06,
      );
    }
    room.trim("aluminum", [x + s * 2.31, 0.61, z], [0.05, 0.4, 0.06]);
    room.trim("aluminum", [x + s * 2.31, 0.81, z], [0.06, 0.055, 0.68]);
    room.trim("steel", [x + s * 0.26, 0.459, z], [0.04, 0.05, 0.59]);
  }
  room.solid("steel", [x, 0.75, z - 0.4], [4.61, 0.69, 0.1]);
}

// Service access outside the curtain wall above the firing bay.
export function roofPlant(room: Room) {
  const roof = RANGE.ceiling + 0.4;
  for (const z of [-28, -22]) {
    room.trim("steel", [-6.2, roof + 0.15, z], [3.5, 0.3, 2.26]);
    room.trim("enamel", [-6.2, roof + 1, z], [3.4, 1.43, 2.18]);
    room.trim("aluminum", [-6.2, roof + 1.75, z], [3.54, 0.09, 2.31]);
    room.trim("steel", [-4.48, roof + 1, z], [0.08, 1.04, 1.85]);
    for (let i = 0; i < 7; i++)
      room.trim(
        "aluminum",
        [-4.4, roof + 0.57 + i * 0.14, z],
        [0.1, 0.05, 1.9],
      );
    for (const u of [-7, -5.4])
      room.taper(
        "steel",
        [u, roof + 1.78, z],
        [u, roof + 1.95, z],
        0.64,
        0.64,
        12,
      );
    room.trim("orange", [-4.44, roof + 1.62, z], [0.1, 0.075, 2.1]);
  }
  for (const z of [-25.28, -24.72]) {
    room.taper(
      "aluminum",
      [-13, roof + 0.35, z],
      [-4, roof + 0.35, z],
      0.2,
      0.2,
      8,
    );
    for (let i = 0; i < 5; i++)
      room.taper(
        "steel",
        [-12.5 + i * 2, roof + 0.35, z],
        [-12.38 + i * 2, roof + 0.35, z],
        0.23,
        0.23,
        8,
      );
  }
  for (let i = 0; i <= 8; i++)
    room.trim(
      "steel",
      [-9, roof + 0.58, RANGE.z - 7.8 + i * 1.95],
      [0.055, 1.16, 0.055],
    );
  for (const y of [roof + 0.6, roof + 1.15])
    room.trim("steel", [-9, y, RANGE.z], [0.06, 0.06, 15.65]);
}
