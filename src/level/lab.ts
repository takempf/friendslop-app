import { BoxGeometry } from "three";
import { COURT } from "@/constants/basketball";
import {
  BARREL_RAMP,
  DROP_SLOTS,
  DROP_RESET,
  LAB,
  PEGS,
  pegCenters,
  POOL,
} from "@/constants/lab";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { flutedBand } from "./fluting";
import type { Room } from "./layout";

function tank(room: Room) {
  const { x, z, halfX, halfZ, bottom } = POOL;
  const depth = -bottom;
  const near = x + halfX,
    far = x - halfX;
  room.solid(
    "lab",
    [(LAB.hall + LAB.entrance) / 2, bottom / 2, z],
    [LAB.entrance - LAB.hall, depth, 2 * LAB.entryHalfWidth],
    0.22,
  );
  for (const side of [-1, 1]) {
    const end = side === 1 ? LAB.hall : LAB.back;
    const lip = side === 1 ? near : far;
    room.solid(
      "lab",
      [(lip + end) / 2, bottom / 2, z],
      [Math.abs(end - lip), depth, LAB.halfWidth * 2],
      0.22,
    );
    const bank = LAB.halfWidth - halfZ;
    room.solid(
      "lab",
      [x, bottom / 2, z + side * (halfZ + bank / 2)],
      [halfX * 2, depth, bank],
      0.22,
    );
    // Submerged walk-out ramps, with the high end flush with the deck.
    const run = 3;
    // Carry the concrete below the tank floor. There is no open gap
    // underneath the ramp where a small prop could become trapped.
    const ramp = new BoxGeometry(3, depth + 0.05, run);
    const vertices = ramp.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const top = vertices.getZ(i) * side > 0 ? 0 : bottom;
      vertices.setY(i, vertices.getY(i) > 0 ? top : bottom - 0.05);
    }
    ramp.computeVertexNormals();
    ramp.translate(x, 0, z + side * (halfZ - run / 2));
    room.solidMesh("concrete", ramp, 0.18);
    room.trim(
      "cool",
      [lip - side * 0.012, -0.14, z],
      [0.024, 0.054, halfZ * 2],
    );
    for (let j = -5; j <= 5; j++)
      room.trim(
        "green",
        [lip - side * 0.012, -0.65, z + j],
        [0.023, 0.76, 0.06],
      );
    // Stainless bridge stringers and recessed guide lights.
    room.trim(
      "steel",
      [x, -0.18, z - 2 + side * 0.89],
      [halfX * 2, 0.25, 0.18],
    );
    room.trim(
      "aluminum",
      [x, -0.057, z - 2 + side * 1.006],
      [halfX * 2, 0.12, 0.032],
    );
    room.trim(
      "cool",
      [x, -0.103, z - 2 + side * 1.023],
      [halfX * 2, 0.015, 0.009],
    );
  }
  room.solid("rubber", [x, -0.07, z - 2], [halfX * 2, 0.14, 2], 0.12);
  for (let i = -4; i <= 4; i++)
    room.trim("steel", [x + i, -0.004, z - 2], [0.018, 0.014, 1.96]);
}

function sides(room: Room, back: number, entrance: number, halfWidth: number) {
  const { z, ceiling: h } = LAB;
  const span = entrance - back;
  for (const s of [-1, 1]) {
    const edge = z + s * halfWidth;
    // The lab entrance shares a partition with the west ball alcove.
    // Keep the lab face in place and stop at the court's concrete backing.
    const inside = edge - s * 0.2;
    const outside =
      s === 1 && entrance === LAB.entrance
        ? COURT.entryZ - COURT.entryWallDepth
        : edge + s * 0.2;
    room.solid(
      "concrete",
      [back + span / 2, h / 2, (inside + outside) / 2],
      [span, h, Math.abs(outside - inside)],
    );
    room.trim(
      "steel",
      [back + span / 2, 0.055, edge - s * 0.217],
      [span, 0.11, 0.045],
    );
    room.trim(
      "concrete",
      [back + span / 2, h - 0.41, edge - s * 0.32],
      [span, 0.82, 0.6],
    );
    for (let x = back + 6; x < entrance; x += 6) {
      room.solid("concrete", [x, h / 2, edge - s * 0.34], [0.43, h, 0.48]);
      room.trim("steel", [x, 0.055, edge - s * 0.55], [0.44, 0.11, 0.08]);
    }
  }
}

// Projecting concrete arms, with a shallow crown so a falling object
// deflects to either side. Use the visible profile for collision as well.
function pegWall(room: Room) {
  const { wall, length } = PEGS;
  const arm = new BoxGeometry(length, 0.19, 0.23, 3, 1, 2);
  const v = arm.attributes.position;
  for (let j = 0; j < v.count; j++) {
    const inset = v.getX(j) > length * 0.49 ? 0.014 : 0;
    const crown = Math.abs(v.getZ(j)) < 0.01 && v.getY(j) > 0 ? 0.068 : 0;
    if (v.getX(j) > 0 && !inset) v.setX(j, length / 2 - 0.014);
    v.setY(j, v.getY(j) + crown - Math.sign(v.getY(j)) * inset);
    v.setZ(j, v.getZ(j) - Math.sign(v.getZ(j)) * inset);
  }
  arm.computeVertexNormals();
  const arms = pegCenters.map(({ y, z }) => {
    room.trim(
      "steel",
      [wall + 0.02, y + PEGS.plateOffset, z],
      [0.04, PEGS.plateHeight, 0.38],
    );
    room.taper(
      "steel",
      [wall + length, y, z],
      [wall + length + 0.004, y, z],
      0.031,
      0.031,
      10,
    );
    return arm.clone().translate(wall + length / 2, y, z);
  });
  room.solidMesh("concrete", mergeGeometries(arms), 0.6);
  // A short steel shoe under each projecting timber. Keep the brackets
  // behind the rolling lane so the load falls clear of a broken section.
  const ramp = BARREL_RAMP;
  for (let i = 0; i < ramp.sections; i++) {
    const distance = (i + 0.5) * ramp.pitch;
    const y = ramp.height + distance * Math.sin(ramp.angle);
    const z = ramp.lip + distance * Math.cos(ramp.angle);
    room.trim("steel", [wall + 0.03, y - 0.41, z], [0.06, 0.76, 0.38]);
    room.solid("steel", [wall + 0.36, y - 0.19, z], [0.72, 0.1, 0.16]);
    room.beam(
      "steel",
      [wall + 0.04, y - 0.68, z],
      [wall + 0.61, y - 0.23, z],
      0.074,
    );
    for (const offset of [-0.125, 0.125])
      room.taper(
        "aluminum",
        [wall + 0.06, y - 0.7, z + offset],
        [wall + 0.079, y - 0.7, z + offset],
        0.023,
        0.023,
        6,
      );
  }
  room.solid(
    "green",
    [wall + 0.085, DROP_RESET[1], DROP_RESET[2]],
    [0.17, 0.47, 1.06],
  );
  for (const {
    position: [x, , z],
  } of DROP_SLOTS) {
    room.solid("steel", [x, LAB.ceiling - 0.17, z], [0.42, 0.35, 0.65]);
    room.trim("green", [x + 0.21, LAB.ceiling - 0.28, z], [0.015, 0.05, 0.58]);
  }
}

export function fitLab(room: Room) {
  const {
    back,
    hall,
    entrance,
    ceiling: h,
    halfWidth,
    entryHalfWidth,
    z,
    rackX,
    rackZ,
    reset,
    pivot,
  } = LAB;
  tank(room);
  sides(room, back, hall, halfWidth);
  sides(room, hall, entrance, entryHalfWidth);
  room.solid("concrete", [back, h / 2, z], [0.48, h, 2 * halfWidth]);
  const wing = halfWidth - entryHalfWidth;
  const panelHeight = 5.4;
  const panelY = h - 4;
  const sill = panelY - panelHeight / 2;
  const head = panelY + panelHeight / 2;
  for (const s of [-1, 1]) {
    const center = z + s * (halfWidth - wing / 2);
    const width = wing + 0.2;
    const panelWidth = wing - 1;
    const jamb = (width - panelWidth) / 2;
    room.solid("concrete", [hall, sill / 2, center], [0.4, sill, width]);
    room.solid(
      "concrete",
      [hall, (head + h) / 2, center],
      [0.4, h - head, width],
    );
    for (const side of [-1, 1])
      room.solid(
        "concrete",
        [hall, panelY, center + (side * (width - jamb)) / 2],
        [0.4, panelHeight, jamb],
      );
    const panel = flutedBand(
      room,
      [hall - 0.2, panelY, center],
      1,
      width,
      panelHeight,
    );
    panel(center, panelWidth, 48);
  }
  pegWall(room);

  // A low rack and a separate reset pedestal frame the unobstructed approach.
  for (const [u, width] of [
    [rackZ, 3.9],
    [reset[2], 1.42],
  ]) {
    room.solid("steel", [rackX, 0.055, u], [0.94, 0.11, width - 0.17]);
    room.solid("concrete", [rackX, 0.465, u], [1.06, 0.71, width - 0.05]);
    room.solid("obsidian", [rackX, 0.865, u], [1.1, 0.09, width]);
    room.trim("warm", [rackX + 0.532, 0.809, u], [0.015, 0.021, width - 0.16]);
  }
  for (const i of [-1, 0, 1])
    room.trim("rubber", [rackX, 0.91, rackZ + i * 1.25], [0.75, 0.018, 1.15]);
  room.solid("steel", [rackX, 1.37, reset[2]], [0.52, 0.92, 1.18]);
  room.solid("green", [rackX + 0.38, 1.32, reset[2]], [0.24, 0.47, 1.06]);
  room.trim("cool", [rackX + 0.497, 1.064, reset[2]], [0.03, 0.03, 0.94]);

  // The impact rig occupies one side bay, leaving a clear view down
  // the centre of the hall to the drop wall.
  const [px, py, pz] = pivot;
  const start = z - halfWidth,
    end = pz + 5;
  room.solid("steel", [px, (py + 0.13) / 2, end], [0.48, py + 0.13, 0.52]);
  room.solid(
    "steel",
    [px, py + 0.42, (start + end) / 2],
    [0.66, 0.58, end - start + 0.6],
  );
  for (const y of [py + 0.13, py + 0.71])
    room.trim(
      "steel",
      [px, y, (start + end) / 2],
      [0.86, 0.09, end - start + 0.6],
    );
  for (const side of [start + 0.55, end]) {
    room.trim("concrete", [px, py - 0.19, side], [1.12, 0.54, 0.92]);
    room.trim("steel", [px, py + 0.065, side], [1.03, 0.092, 0.86]);
  }
  room.solid("aluminum", [px, py + 0.06, pz], [0.68, 0.23, 0.84]);
  room.trim("steel", [px, py, pz], [0.38, 0.39, 0.56]);
  room.solid("concrete", [px - 7.8, 2.65, pz], [0.52, 5.3, 8.4]);
  room.solid("rubber", [px - 7.4, 1.65, pz], [0.32, 3.3, 7.8], 0.12);
  const [dx, , dz] = LAB.dummy;
  room.solid("concrete", [dx, 0.32, dz], [1.8, 0.64, 1.9], 0.15);
  room.solid("rubber", [dx, 0.67, dz], [1.8, 0.06, 1.9], 0.15);
  room.trim("steel", [dx, 0.045, dz], [1.81, 0.09, 1.91]);
}
