import { BoxGeometry } from "three";
import { LAB, POOL } from "@/constants/lab";
import type { Room } from "./layout";

function tank(room: Room) {
  const { x, z, halfX, halfZ, bottom } = POOL;
  const depth = -bottom;
  const near = x + halfX,
    far = x - halfX;
  for (const side of [-1, 1]) {
    const end = side === 1 ? LAB.entrance : LAB.back;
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

export function fitLab(room: Room) {
  const {
    back,
    entrance,
    ceiling: h,
    halfWidth,
    z,
    rackX,
    rackZ,
    reset,
    pivot,
  } = LAB;
  const span = entrance - back;
  tank(room);
  room.solid("concrete", [back, h / 2, z], [0.48, h, 2 * halfWidth]);
  room.pieces.push({
    finish: "concrete",
    center: [back + 0.295, 6.1, z],
    size: [0.09, 5.4, 17.8],
    flutes: 112,
    end: -1,
  });
  for (const s of [-1, 1]) {
    const edge = z + s * halfWidth;
    room.solid("concrete", [back + span / 2, h / 2, edge], [span, h, 0.4]);
    room.trim(
      "steel",
      [back + span / 2, 0.055, edge - s * 0.217],
      [span, 0.11, 0.045],
    );
    // A continuous shadow gap and concealed wall washer above each bay.
    room.trim(
      "concrete",
      [back + span / 2, 6.56, edge - s * 0.29],
      [span, 0.64, 0.44],
    );
    room.trim(
      "steel",
      [back + span / 2, 6.21, edge - s * 0.343],
      [span, 0.065, 0.29],
    );
    room.trim(
      "warm",
      [back + span / 2, 6.173, edge - s * 0.418],
      [span, 0.018, 0.09],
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

  // A gantry carries the pendulum clear of the travelling bridge.
  const [px, py, pz] = pivot;
  room.solid("steel", [px, py + 0.42, z], [0.66, 0.58, halfWidth * 2]);
  for (const y of [py + 0.13, py + 0.71])
    room.trim("steel", [px, y, z], [0.86, 0.09, halfWidth * 2]);
  for (const s of [-1, 1]) {
    const end = z + s * (halfWidth - 0.55);
    room.trim("concrete", [px, py - 0.19, end], [1.12, 0.54, 0.92]);
    room.trim("steel", [px, py + 0.065, end], [1.03, 0.092, 0.86]);
  }
  room.solid("aluminum", [px, py + 0.06, pz], [0.68, 0.23, 0.84]);
  room.trim("steel", [px, py, pz], [0.38, 0.39, 0.56]);
  // Backstop and articulated dummy's pedestal.
  room.solid("rubber", [back + 0.4, 1.65, pz], [0.32, 3.3, 7.8], 0.12);
  room.solid("concrete", [-25, 0.32, -16.6], [1.8, 0.64, 1.9], 0.15);
  room.solid("rubber", [-25, 0.67, -16.6], [1.8, 0.06, 1.9], 0.15);
  room.trim("steel", [-25, 0.045, -16.6], [1.81, 0.09, 1.91]);
}
