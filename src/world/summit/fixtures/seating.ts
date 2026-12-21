import {
  BufferGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Shape,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Finish, Room } from "@/world/summit/layout";

// Profiles through the upholstered edge, in metres. The twin lips around
// the recessed seam are part of the cushion, including at grazing angles.
const welt = [
  [0.024, -0.043, 0.5],
  [0.006, -0.032, 0.68],
  [0, -0.011, 0.86],
  [0, 0.021, 0.9],
  [0.004, 0.027, 0.6],
  [0.002, 0.03, 1.06],
  [0.004, 0.034, 1.0],
  [0.012, 0.042, 0.95],
  [0.033, 0.052, 1],
  [0.058, 0.056, 1],
];

function cushion(depth: number, back: boolean) {
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const width = 0.84;
  const corners = 4;
  const steps = 4;
  const stride = corners * (steps + 1);
  const radius = 0.076;
  for (const [inset, h, shade] of welt) {
    for (let i = 0; i < stride; i++) {
      const corner = Math.floor(i / (steps + 1));
      const a = ((corner + (i % (steps + 1)) / steps) * Math.PI) / 2;
      const nx = Math.cos(a),
        nz = Math.sin(a);
      const x =
        (corner === 0 || corner === 3 ? 1 : -1) * (depth / 2 - radius) +
        nx * (radius - inset);
      const z =
        (corner < 2 ? 1 : -1) * (width / 2 - radius) + nz * (radius - inset);
      // Extend the weave around the sides of the cushion.
      const side = 0.056 - h;
      positions.push(x, h, z);
      uvs.push((x + nx * side) / 0.24, (z + nz * side) / 0.24);
      const light =
        shade * (1 - 0.32 * Math.max(0, (back ? x : -x) / (depth * 0.5)) ** 3);
      colors.push(light, light, light);
      const j = positions.length / 3 - 1;
      const k = j + 1 - (i === stride - 1 ? stride : 0);
      if (j >= stride)
        indices.push(j - stride, j, k, k, k - stride, j - stride);
    }
  }
  // Shallow crown and a slight lumbar roll on the back pad.
  const top = positions.length / 3;
  positions.push(back ? 0.095 : 0, back ? 0.082 : 0.065, 0);
  uvs.push(back ? 0.095 / 0.24 : 0, 0);
  colors.push(1, 1, 1);
  for (let i = 0; i < stride; i++) {
    const j = top - stride + i;
    indices.push(top, top - stride + ((i + 1) % stride), j);
    if (i > 0 && i < stride - 1) indices.push(0, i, i + 1);
  }
  const g = new BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

// Form the visible frame from constant-section bent sheet. All pieces end
// up in the room's existing material batches, including the armrest returns.
function pressed(profile: Shape, width: number) {
  const g = new ExtrudeGeometry(profile, {
    depth: width - 0.006,
    bevelSize: 0.003,
    bevelThickness: 0.003,
    bevelSegments: 1,
    curveSegments: 5,
  }).translate(0, 0, 0.003 - width / 2);
  return mergeVertices(g);
}

function seatShell() {
  const p = new Shape();
  p.moveTo(0.36, 0.361);
  p.lineTo(-0.21, 0.361);
  p.quadraticCurveTo(-0.305, 0.361, -0.325, 0.465);
  p.lineTo(-0.44, 1.005);
  p.lineTo(-0.462, 1.001);
  p.lineTo(-0.347, 0.46);
  p.quadraticCurveTo(-0.322, 0.338, -0.21, 0.338);
  p.lineTo(0.36, 0.338);
  return pressed(p, 0.807);
}

function armRest() {
  const p = new Shape();
  p.moveTo(-0.274, 0.339);
  p.lineTo(0.16, 0.339);
  p.quadraticCurveTo(0.312, 0.339, 0.312, 0.49);
  p.lineTo(0.312, 0.59);
  p.quadraticCurveTo(0.312, 0.71, 0.188, 0.71);
  p.lineTo(-0.237, 0.71);
  p.lineTo(-0.237, 0.678);
  p.lineTo(0.188, 0.678);
  p.quadraticCurveTo(0.28, 0.678, 0.28, 0.59);
  p.lineTo(0.28, 0.49);
  p.quadraticCurveTo(0.28, 0.371, 0.16, 0.371);
  p.lineTo(-0.274, 0.371);
  return pressed(p, 0.056);
}

export function windowBench(room: Room, z: number) {
  const x = -0.88;
  const part = (finish: Finish, geometry: BufferGeometry, u: number) =>
    room.pieces.push({ finish, geometry: geometry.translate(x, 0, u) });
  // Recessed spine, center table, and a pair of anchored T pedestals.
  room.solid("steel", [x, 0.272, z], [0.18, 0.128, 4.57]);
  room.trim("aluminum", [x + 0.089, 0.295, z], [0.008, 0.014, 4.45]);
  room.trim("steel", [x, 0.373, z], [0.47, 0.084, 0.43]);
  room.solid("obsidian", [x, 0.44, z], [0.728, 0.056, 0.624]);
  for (const s of [-1, 1]) {
    const pedestal = z + s * 1.32;
    room.solid("aluminum", [x, 0.144, pedestal], [0.132, 0.226, 0.108]);
    room.solid("aluminum", [x, 0.04, pedestal], [0.636, 0.052, 0.13]);
    room.trim("steel", [x, 0.009, pedestal], [0.601, 0.018, 0.115]);
    for (const foot of [-0.256, 0.256]) {
      room.taper(
        "steel",
        [x + foot, 0.066, pedestal],
        [x + foot, 0.073, pedestal],
        0.019,
        0.018,
        12,
      );
      room.taper(
        "aluminum",
        [x + foot, 0.073, pedestal],
        [x + foot, 0.079, pedestal],
        0.012,
        0.012,
        6,
      );
    }
    for (const offset of [0.86, 1.78]) {
      const u = z + s * offset;
      part("steel", seatShell(), u);
      part("weave", cushion(0.648, false).translate(0.061, 0.407, 0), u);
      part(
        "weave",
        cushion(0.606, true).rotateZ(-1.36).translate(-0.339, 0.743, 0),
        u,
      );
      room.trim("steel", [x, 0.322, u], [0.48, 0.028, 0.52]);
    }
    for (const offset of [0.4, 1.32, 2.24]) {
      const u = z + s * offset;
      part("aluminum", armRest(), u);
      room.trim("steel", [x - 0.016, 0.736, u], [0.503, 0.054, 0.081]);
      room.trim("steel", [x, 0.32, u], [0.316, 0.036, 0.092]);
      room.colliders.push({
        center: [x, 0.562, u],
        size: [0.57, 0.4, 0.074],
        finish: "aluminum",
        restitution: 0.5,
      });
    }
    // Keep the soft surfaces and their bent shells on simple colliders.
    const u = z + s * 1.32;
    room.colliders.push(
      {
        center: [x + 0.042, 0.404, u],
        size: [0.686, 0.132, 1.78],
        finish: "weave",
        restitution: 0.32,
      },
      {
        center: [x - 0.34, 0.75, u],
        size: [0.156, 0.58, 1.78],
        finish: "weave",
        restitution: 0.32,
      },
    );
  }
}
