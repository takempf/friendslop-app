import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Matrix3,
  type Material,
  Mesh,
  PlaneGeometry,
  Quaternion,
  type Raycaster,
  Shape,
  Vector3,
} from "three";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box, Finish, Piece, Room } from "./layout";
import { bakeSpill, shadeConcrete } from "./lighting";
import { panelPitch, panelSeam } from "./fixtures";

const up = new Vector3(0, 1, 0);

// Keep the regular grid for baked lighting, adding just one row at each
// edge. Project the outer vertices onto a rounded box and use radial normals
// there so broad faces remain flat. The outer dimensions stay unchanged.
function easedBox(
  { center, size, flushZ }: Box,
  radius: number,
  detailed: boolean,
) {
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
    // At a butt joint, carry the side and its normal to the mating face.
    if (axis.z === flushZ && (axis.x || axis.y)) {
      p.z += axis.z * radius;
      axis.z = 0;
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

// Roll the long faces into the underside. Keep the ends square against the jambs.
function roundedLowerEdge(
  { center, size }: Box,
  { radius, bothFaces }: NonNullable<Box["lowerEdge"]>,
) {
  // Build in local coordinates with the span along X, including for the
  // perpendicular physics entrance. Rotate the grain with the slab.
  const alongZ = size[2] > size[0];
  const [width, height, depth] = alongZ ? [size[2], size[1], size[0]] : size;
  const [cx, cy, cz] = alongZ ? [-center[2], center[1], center[0]] : center;
  const arcRows = 8;
  const flatRows = Math.ceil(height / 0.9);
  const rows = flatRows + arcRows;
  // Start in row units. Keep the usual lighting samples above the bend.
  const box = new BoxGeometry(
    width,
    rows,
    depth,
    Math.ceil(width / 0.9),
    rows,
    1,
  );
  const { position, normal, uv } = box.attributes;
  const tangentY = radius - height / 2;
  const tangentZ = depth / 2 - radius;
  for (let i = 0; i < position.count; i++) {
    const row = position.getY(i) + rows / 2;
    const back = bothFaces && normal.getZ(i) < 0;
    let y = tangentY + ((row - arcRows) / flatRows) * (height - radius);
    let z = position.getZ(i);
    let v = y;
    if (row < arcRows) {
      const angle = (row / arcRows) * (Math.PI / 2);
      const ny = -Math.cos(angle);
      const side = Math.sign(z);
      const nz = side * Math.sin(angle);
      y = tangentY + radius * ny;
      v = y;
      if (side > 0 || bothFaces) z = side * tangentZ + radius * nz;
      // Unwrap the grain by arc length, continuing it along the underside.
      if (normal.getY(i) < 0) {
        v = tangentY - (radius * Math.PI) / 2 + z - tangentZ;
      } else if (normal.getZ(i) > 0 || back) {
        normal.setXYZ(i, 0, ny, nz);
        v = tangentY - radius * (Math.PI / 2 - angle);
      }
    }
    if (back) {
      v = 2 * tangentY - Math.PI * radius - 2 * tangentZ - v;
    }
    const x = position.getX(i);
    position.setXYZ(i, x, y, z);
    const u = normal.getX(i) ? z + cz : x + cx;
    const worldV = normal.getY(i) > 0 ? -z - cz : v + cy;
    uv.setXY(i, u / 2, worldV / 2);
  }
  box.translate(cx, cy, cz);
  return alongZ ? box.rotateY(Math.PI / 2) : box;
}

// Fold the toe, face and sloping cap from one profile. Only long runs need
// intermediate lighting samples, and the short returns keep their silhouette.
function baseboard({ center, size }: Box, side: number) {
  const [x, h, z] = size;
  const d = Math.min(x, z);
  const span = Math.max(x, z);
  const profile = new Shape();
  profile.moveTo(0, 0);
  profile.lineTo(d, 0);
  profile.lineTo(d, 0.022);
  profile.lineTo(d - 0.012, 0.038);
  profile.lineTo(d - 0.012, h - 0.034);
  profile.lineTo(d, h - 0.028);
  profile.lineTo(d, h - 0.014);
  profile.lineTo(d - 0.014, h);
  profile.lineTo(0, h);
  const strip = new ExtrudeGeometry(profile, {
    depth: span,
    steps: Math.ceil(span / 2),
    bevelEnabled: false,
  });
  strip.translate(-d / 2, -h / 2, -span / 2);
  strip.rotateY(x > z ? (-side * Math.PI) / 2 : side > 0 ? 0 : Math.PI);
  return mergeVertices(strip.translate(...center));
}

function shape(piece: Piece) {
  if ("geometry" in piece)
    return piece.finish === "concrete"
      ? projectUVs(piece.geometry)
      : piece.geometry;
  if ("center" in piece) {
    const [x, y, z] = piece.size;
    if ("baseboard" in piece) return baseboard(piece, piece.baseboard);
    if (piece.finish === "warm" && y === 0)
      return new PlaneGeometry(x, z)
        .rotateX(Math.PI / 2)
        .translate(...piece.center);
    if (piece.lowerEdge) return roundedLowerEdge(piece, piece.lowerEdge);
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
      // The normal map supplies the ribs. Only subdivide for vertex lighting.
      return projectUVs(
        new PlaneGeometry(z, y, Math.ceil(z / 1.5), Math.ceil(y / 1.5))
          .rotateY((-piece.end * Math.PI) / 2)
          .translate(...piece.center),
      );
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
  const stoneBias = new Matrix3().makeRotation(0.29);
  for (const piece of room.pieces) {
    let batch = batches.get(piece.finish);
    if (!batch) batches.set(piece.finish, (batch = []));
    const geometry = shape(piece);
    if (piece.finish === "concrete") shadeConcrete(geometry, piece, room);
    // Angle the grain to avoid stacked veins on tall panels and headers.
    if (
      piece.finish === "obsidian" &&
      (room.zone === "court" || "lowerEdge" in piece)
    ) {
      const uv = geometry.getAttribute("uv");
      if ("applyMatrix3" in uv) uv.applyMatrix3(stoneBias);
    }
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
