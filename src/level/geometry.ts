import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  type Material,
  Mesh,
  PlaneGeometry,
  Quaternion,
  type Raycaster,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box, Finish, Piece, Room } from "./layout";
import { bakeSpill, shadeConcrete } from "./lighting";
import { panelPitch, panelSeam } from "./fixtures";

const up = new Vector3(0, 1, 0);

// Keep the regular grid for baked lighting, adding just one row at each
// edge. Project the outer vertices onto a rounded box and use radial normals
// there so broad faces remain flat. The outer dimensions stay unchanged.
function easedBox({ center, size }: Box, radius: number, detailed: boolean) {
  const cuts = (d: number) => (detailed ? Math.ceil(d / 0.9) : 1) + 2;
  const [x, y, z] = size;
  const box = new BoxGeometry(x, y, z, cuts(x), cuts(y), cuts(z));
  const { position } = box.attributes;
  const smooth = box.attributes.normal.clone();
  const axis = new Vector3();
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    for (let a = 0; a < 3; a++) {
      const d = size[a];
      const t = (2 * p.getComponent(a)) / d;
      const edge = Math.abs(t) > 0.99999;
      axis.setComponent(a, edge ? Math.sign(t) : 0);
      const inner = edge ? Math.sign(t) : (t * cuts(d)) / (cuts(d) - 2);
      p.setComponent(a, inner * (d / 2 - radius));
    }
    axis.normalize();
    p.addScaledVector(axis, radius);
    position.setXYZ(i, p.x, p.y, p.z);
    smooth.setXYZ(i, axis.x, axis.y, axis.z);
  }
  // Choose the projection from the flat face, even at a rounded corner.
  projectUVs(box.translate(...center));
  return box.setAttribute("normal", smooth);
}

function shape(piece: Piece) {
  if ("geometry" in piece)
    return piece.finish === "concrete"
      ? projectUVs(piece.geometry)
      : piece.geometry;
  if ("center" in piece) {
    const [x, y, z] = piece.size;
    if (piece.finish === "cool") {
      const light = new BoxGeometry(x, y, z);
      const { uv, normal } = light.attributes;
      // Interpolate unwrapped cell coordinates only on the emitting face.
      // The edges and all other strip lights sample a solid cell centre.
      for (let i = 0; i < uv.count; i++) {
        if ("grid" in piece && normal.getY(i) < 0)
          uv.setXY(
            i,
            (uv.getX(i) * x + panelSeam / 2) / panelPitch,
            (uv.getY(i) * z + panelSeam / 2) / panelPitch,
          );
        else uv.setXY(i, 0.5, 0.5);
      }
      return light.translate(...piece.center);
    }
    if ("bays" in piece) {
      const window = new BoxGeometry(x, y, z);
      const { uv, normal } = window.attributes;
      // U counts bonded panes. V is the physical depth in pane widths, or
      // zero on the exposed cut ends of the slab.
      const depth = (Math.min(x, z) * piece.bays) / Math.max(x, z);
      for (let i = 0; i < uv.count; i++) {
        const face = x < z ? normal.getX(i) : normal.getZ(i);
        uv.setXY(i, uv.getX(i) * piece.bays, face ? depth : 0);
      }
      return window.translate(...piece.center);
    }
    if ("clip" in piece) {
      // Chamfer the two outer perimeters. With hundreds of jaws, subdivide
      // only through the thickness (28 triangles per jaw).
      const depth = Math.min(x, z);
      const plate = new BoxGeometry(Math.max(x, z), y, depth, 1, 1, 3);
      const { position } = plate.attributes;
      const bevel = 0.001;
      for (let i = 0; i < position.count; i++) {
        const u = position.getX(i),
          v = position.getY(i),
          w = position.getZ(i);
        if (Math.abs(w) > depth / 3)
          position.setXY(i, u - Math.sign(u) * bevel, v - Math.sign(v) * bevel);
        else position.setZ(i, Math.sign(w) * (depth / 2 - bevel));
      }
      plate.computeVertexNormals();
      if (x < z) plate.rotateY(Math.PI / 2);
      return projectUVs(plate.translate(...piece.center));
    }
    if ("flutes" in piece) {
      // One continuous folded face. The smooth backing closes the panel.
      const panel = new PlaneGeometry(
        z,
        y,
        6 * piece.flutes,
        Math.ceil(y / 1.5),
      );
      const { position } = panel.attributes;
      const profile = [0, 0, 1, 1, 1, 0];
      for (let i = 0; i < position.count; i++) {
        const column = i % (piece.flutes * 6 + 1);
        position.setZ(i, x * (0.5 - profile[column % 6]));
      }
      panel.computeVertexNormals();
      panel.rotateY((-piece.end * Math.PI) / 2).translate(...piece.center);
      // Keep a continuous texture projection across the steep sides of
      // the folds. Switching projection axis there stretches each texel.
      const { uv } = panel.attributes;
      for (let i = 0; i < position.count; i++)
        uv.setXY(i, position.getZ(i) / 2, position.getY(i) / 2);
      return panel;
    }
    // Long, thin rails also need intermediate samples for ceiling reflections.
    const detailed = !["warm", "glass"].includes(piece.finish);
    const thickness = Math.min(x, y, z);
    if (
      thickness >= 0.05 &&
      !["court", "tile", "deck", "lab", "glass", "warm"].includes(piece.finish)
    ) {
      const radius = Math.min(
        piece.finish === "obsidian" ? 0.026 : 0.018,
        thickness * 0.18,
      );
      return easedBox(piece, radius, detailed);
    }
    const cuts = (length: number) => (detailed ? Math.ceil(length / 0.9) : 1);
    return projectUVs(
      new BoxGeometry(x, y, z, cuts(x), cuts(y), cuts(z)).translate(
        ...piece.center,
      ),
    );
  }
  const start = new Vector3(...piece.from);
  const axis = new Vector3(...piece.to).sub(start);
  const length = axis.length();
  const center = start.addScaledVector(axis, 0.5);
  const geometry =
    "sides" in piece
      ? new CylinderGeometry(piece.tip, piece.base, length, piece.sides)
      : new BoxGeometry(
          piece.width,
          length,
          piece.depth,
          Math.ceil(piece.width / 0.9),
          Math.ceil(length / 0.9),
          Math.ceil(piece.depth / 0.9),
        );
  geometry.applyQuaternion(
    new Quaternion().setFromUnitVectors(up, axis.normalize()),
  );
  return projectUVs(geometry.translate(center.x, center.y, center.z));
}

// Slats, fluting and other trim share a collider with their backing.
// Only reconstruct the few pieces touched by a short surface probe.
export function trimQuery(rooms: Room[], material: Material) {
  const trim: { box: Box3; piece: Piece; mesh?: Mesh }[] = [];
  for (const room of rooms) {
    // Room.solid and Room.windows share the centre tuple with their collider.
    const solid = new Set(room.colliders.map(({ center }) => center));
    for (const piece of room.pieces) {
      if ("geometry" in piece) continue;
      const box = new Box3();
      if ("center" in piece) {
        if (solid.has(piece.center)) continue;
        box.setFromCenterAndSize(
          new Vector3(...piece.center),
          new Vector3(...piece.size),
        );
      } else {
        box.setFromPoints([
          new Vector3(...piece.from),
          new Vector3(...piece.to),
        ]);
        box.expandByScalar(
          "sides" in piece
            ? Math.max(piece.tip, piece.base)
            : Math.max(piece.width, piece.depth) / 2,
        );
      }
      trim.push({ box, piece });
    }
  }
  return (ray: Raycaster) => {
    const area = new Box3().setFromPoints([
      ray.ray.origin,
      ray.ray.at(ray.far, new Vector3()),
    ]);
    const nearby = [];
    for (const part of trim) {
      if (!part.box.intersectsBox(area)) continue;
      nearby.push((part.mesh ??= new Mesh(shape(part.piece), material)));
    }
    return ray.intersectObjects(nearby, false)[0];
  };
}

// Project once at build time. A tile always covers two metres even when
// adjacent panels have very different proportions.
export function projectUVs(geometry: BufferGeometry) {
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(normal.getX(i)),
      y = Math.abs(normal.getY(i)),
      z = Math.abs(normal.getZ(i));
    const u = x > y && x > z ? position.getZ(i) : position.getX(i);
    const v = y > x && y > z ? -position.getZ(i) : position.getY(i);
    uv.setXY(i, u / 2, v / 2);
  }
  return geometry;
}

/** Keep room-level frustum culling with a single draw per finish in each room. */
export function batchRoom(room: Room) {
  const batches = new Map<Finish, BufferGeometry[]>();
  for (const piece of room.pieces) {
    let batch = batches.get(piece.finish);
    if (!batch) batches.set(piece.finish, (batch = []));
    const geometry = shape(piece);
    if (piece.finish === "concrete") shadeConcrete(geometry, piece, room);
    batch.push(geometry);
  }
  return Array.from(batches, ([finish, parts]) => {
    const geometry = mergeGeometries(parts);
    if (finish !== "glass" && finish !== "warm" && finish !== "cool")
      bakeSpill(geometry, room.zone);
    geometry.computeBoundingSphere();
    return { zone: room.zone, finish, geometry };
  });
}

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
