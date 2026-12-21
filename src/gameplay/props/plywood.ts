import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Quaternion,
  Vector2,
  Vector3,
} from "three";
import { randomStream } from "@/level/geometry";
import type { Sheet } from "./crate";

const stain = new Color(0xd4a26e);
const inside = new Color(0xe0b788);
const fibres = new Color(0xffdda2);
const bevel = new Color(0xeac08c);
const edge = [0xa57144, 0xe8bd82, 0xb18353, 0xe8bd82, 0xa57144].map(
  (hex) => new Color(hex),
);
const core = [new Color(0xeac28a)];
const timber = new Color(0xbf8c59);
const endGrain = [new Color(0xa87848)];

// Use the same part of the veneer map on intact timber and its splinters.
export function grainOffset(id: number, target: Vector2) {
  return target.set(id / 8, id * 0.381);
}

// A convex footprint carries the load. Within each triangle from the
// centre to a crack, tear the silhouette and peel the stained skin back
// independently. Even narrow wedges keep their torn edges inside the fan.
export function planPlywood(
  face: Sheet,
  polygon = face.outline,
  center = new Vector2(),
  maxCuts = 40,
) {
  const corner = face.outline[2];
  const sides = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const sawn =
      Math.abs(a.x + b.x) > 2 * corner.x - 1e-6 ||
      Math.abs(a.y + b.y) > 2 * corner.y - 1e-6;
    const crossGrain = Math.abs(b.x - a.x);
    const alongGrain = Math.abs(b.y - a.y);
    const cuts = sawn
      ? 1
      : Math.min(maxCuts, 3 + Math.floor(crossGrain * 96 + alongGrain * 7));
    const tear = crossGrain / (crossGrain + alongGrain);
    return {
      a,
      b,
      cuts,
      tear,
      layers: sawn ? (face.solid ? endGrain : edge) : core,
      strip: sawn ? bevel : fibres,
    };
  });
  // Each interval has two faces, two bevel strips and a quad per ply.
  // Write directly into the final buffers during a shot.
  const count = sides.reduce(
    (sum, side) => sum + side.cuts * (18 + side.layers.length * 6),
    0,
  );
  return { face, sides, center, count };
}

export function plywoodBuffer(count: number) {
  const g = new BufferGeometry();
  for (const name of ["position", "color", "normal", "uv"]) {
    const size = name === "uv" ? 2 : 3;
    g.setAttribute(
      name,
      new BufferAttribute(new Float32Array(count * size), size),
    );
  }
  return g;
}

export function writePlywood(
  geometry: BufferGeometry,
  start: number,
  { face, sides, center }: ReturnType<typeof planPlywood>,
  random?: () => number,
) {
  const half = face.depth / 2;
  const corner = face.outline[2];
  const xyz = geometry.attributes.position.array;
  const rgb = geometry.attributes.color.array;
  const uv = geometry.attributes.uv.array;
  let cursor = start;
  function vertex(p: Vector2, z: number, color: Color) {
    xyz[cursor * 3] = p.x - center.x;
    xyz[cursor * 3 + 1] = p.y - center.y;
    xyz[cursor * 3 + 2] = z;
    color.toArray(rgb, cursor * 3);
    // Preserve sheet coordinates right across each split.
    uv[cursor * 2] = (face.solid ? 1.34 : 1) * p.x + face.shift.x;
    uv[cursor * 2 + 1] = (face.solid ? 0.6 : 1) * p.y + face.shift.y;
    cursor++;
  }

  // Bevel the factory perimeter only. Both edges at a corner must meet
  // at the same depth, even where a new crack crosses the bevel.
  const depth = (p: Vector2) =>
    Math.abs(p.x) > corner.x - 1e-6 || Math.abs(p.y) > corner.y - 1e-6
      ? half - 0.0014
      : half;
  for (const { a, b, cuts, layers, tear, strip } of sides) {
    let last = a,
      lip = a.clone().lerp(center, 0.005);
    for (let k = 1; k <= cuts; k++) {
      const t = k < cuts && random ? (k + 0.6 * (random() - 0.5)) / cuts : 1;
      const p = a.clone().lerp(b, t);
      let peel = 0;
      if (t < 1 && random) {
        p.lerp(center, random() ** 3 * (0.026 + 0.31 * tear));
        peel = (0.08 + 0.53 * tear) * random() ** 5;
      }
      const inner = p.clone().lerp(center, 0.005 + peel);

      for (const sign of [1, -1]) {
        const [u, v, x, y] =
          sign > 0 ? [last, p, lip, inner] : [p, last, inner, lip];
        const tint = face.solid ? timber : sign > 0 ? stain : inside;
        vertex(center, sign * half, tint);
        vertex(x, sign * half, tint);
        vertex(y, sign * half, tint);
        vertex(u, sign * depth(u), strip);
        vertex(v, sign * depth(v), strip);
        vertex(y, sign * half, strip);
        vertex(u, sign * depth(u), strip);
        vertex(y, sign * half, strip);
        vertex(x, sign * half, strip);
      }

      for (let j = 0; j < layers.length; j++) {
        const lo = (2 * j) / layers.length - 1;
        const hi = (2 * (j + 1)) / layers.length - 1;
        const tint = layers[j];
        vertex(last, lo * depth(last), tint);
        vertex(p, lo * depth(p), tint);
        vertex(p, hi * depth(p), tint);
        vertex(last, lo * depth(last), tint);
        vertex(p, hi * depth(p), tint);
        vertex(last, hi * depth(last), tint);
      }
      last = p;
      lip = inner;
    }
  }
}

export function plywood(face: Sheet) {
  const plan = planPlywood(face);
  const g = plywoodBuffer(plan.count);
  writePlywood(g, 0, plan);
  g.computeVertexNormals();
  return g;
}

// A level shot at the shelf usually hits the narrow edge. Keep the crack
// in grain coordinates but put the puncture and reflected spray on that edge.
export function impactPlane(face: Sheet, local: Vector3) {
  const { x: w, y: h } = face.outline[2];
  const half = face.depth / 2;
  if (face.solid) {
    const dx = w - Math.abs(local.x);
    const dy = h - Math.abs(local.y);
    const dz = half - Math.abs(local.z);
    if (Math.min(dx, dy) < dz) {
      const edge = dx < dy;
      const turn = edge
        ? new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
        : new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
      return {
        rotation: face.rotation.clone().multiply(turn),
        w: edge ? half : w,
        h: edge ? h : half,
        half: edge ? w : h,
      };
    }
  }
  return { rotation: face.rotation, w, h, half };
}

// Chipped veneer around a dark puncture, with the longest splits following
// the grain. Clamp at the seam so damage never bleeds onto the next sheet.
export function puncture(
  face: Sheet,
  hit: Vector3,
  damage: number,
  layer: number,
) {
  const at = hit.clone().applyQuaternion(face.rotation.clone().invert());
  const { rotation, w, h, half } = impactPlane(face, at);
  if (rotation !== face.rotation)
    at.copy(hit).applyQuaternion(rotation.clone().invert());
  const side = at.z >= face.offset ? 1 : -1;
  const z = face.offset + side * (half + 0.0005 + layer * 0.00025);
  const random = randomStream(
    Math.round(at.x * 1000) ^ Math.round(at.y * 500000),
  );
  const radius = 0.017 + damage * 0.003;
  const xyz: number[] = [],
    rgb: number[] = [],
    indices: number[] = [];
  const hole = new Color(0x26150e);
  function vertex(x: number, y: number, color: Color) {
    xyz.push(
      Math.max(-w, Math.min(w, at.x + x)),
      Math.max(-h, Math.min(h, at.y + y)),
      z,
    );
    rgb.push(color.r, color.g, color.b);
  }
  vertex(0, 0, hole);
  const n = 32;
  for (let i = 0; i < n; i++) {
    const angle = side * ((i * Math.PI * 2) / n);
    const x = Math.cos(angle),
      y = Math.sin(angle);
    const r = radius * (0.72 + random() * 0.42);
    const peel = r * (1.18 + random() * 0.8);
    const split = i % (n / 2) === n / 4;
    vertex(x * r, y * r, hole);
    vertex(
      x * peel,
      y * peel * (split ? 2.2 : 1 + random()),
      split ? hole : fibres,
    );
    const a = 1 + i * 2,
      b = 1 + ((i + 1) % n) * 2;
    indices.push(0, a, b, a, a + 1, b + 1, a, b + 1, b);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  g.setAttribute("color", new Float32BufferAttribute(rgb, 3));
  g.setAttribute(
    "uv",
    new BufferAttribute(new Float32Array((xyz.length / 3) * 2), 2),
  );
  g.setIndex(indices);
  g.computeVertexNormals();
  return g.applyQuaternion(rotation);
}
