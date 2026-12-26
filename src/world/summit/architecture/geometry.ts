import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Matrix3,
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
import type { Box, Finish, Piece, Room } from "@/world/summit/layout";
import {
  impactSurface,
  type ImpactSurface,
} from "@/gameplay/impacts/impactSurface";
import { bakeSpill, shadeConcrete } from "@/world/summit/lighting/lighting";
import { panelPitch, panelSeam } from "@/world/summit/fixtures/fixtures";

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

// Roll the front or both long faces. Only exposed ends need the same curve.
function roundedEdge(
  { center, size }: Box,
  { radius, faces, side }: NonNullable<Box["roundedEdge"]>,
) {
  // Build the curve at the bottom with the span along X. Rotate the
  // finished slab and its grain together for other orientations.
  const bothFaces = faces !== "front";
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
    const end = normal.getX(i);
    let x = position.getX(i);
    let y = tangentY + ((row - arcRows) / flatRows) * (height - radius);
    let z = position.getZ(i);
    let v = y;
    if (row < arcRows) {
      const angle = (row / arcRows) * (Math.PI / 2);
      const ny = -Math.cos(angle);
      const sin = Math.sin(angle);
      const nz = Math.sign(z) * sin;
      y = tangentY + radius * ny;
      v = y;
      if (z > 0 || bothFaces) z = Math.sign(z) * tangentZ + radius * nz;
      if (faces === "all") {
        // Inset the entire row so the end and side arcs meet at the corner.
        x *= 1 - (2 * radius * (1 - sin)) / width;
        if (end) normal.setXYZ(i, end * sin, ny, 0);
      }
      // Unwrap the grain by arc length, continuing it along the underside.
      if (!end && normal.getY(i) < 0) {
        v = tangentY - (radius * Math.PI) / 2 + z - tangentZ;
      } else if (normal.getZ(i) > 0 || back) {
        normal.setXYZ(i, 0, ny, nz);
        v = tangentY - radius * (Math.PI / 2 - angle);
      }
    }
    if (back) {
      v = 2 * tangentY - Math.PI * radius - 2 * tangentZ - v;
    }
    position.setXYZ(i, x, y, z);
    const u = end ? z + cz : x + cx;
    const worldV = normal.getY(i) > 0 ? -z - cz : v + cy;
    uv.setXY(i, u / 2, worldV / 2);
  }
  if (side === "top") box.rotateZ(Math.PI);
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

function shape(piece: Piece, detail: "near" | "far" | "probe") {
  const distant = detail === "far";
  if ("geometry" in piece && distant && piece.coarse) return piece.coarse;
  if ("geometry" in piece)
    return piece.finish === "concrete"
      ? projectUVs(piece.geometry)
      : piece.geometry;
  if ("center" in piece) {
    const [x, y, z] = piece.size;
    // The lacquered maple is a playing surface. Its full-depth collider
    // remains in the layout, but the slab edge and soffit are concrete.
    if (piece.finish === "court") {
      const cuts = (length: number) =>
        detail === "probe" ? 1 : Math.ceil(length / 0.9);
      return projectUVs(
        new PlaneGeometry(x, z, cuts(x), cuts(z))
          .rotateX(-Math.PI / 2)
          .translate(piece.center[0], piece.center[1] + y / 2, piece.center[2]),
      );
    }
    // Square joints close the shell. The outside faces don't need the
    // dense vertex grid used for indoor ceiling light reflections.
    if (piece.exterior)
      return projectUVs(new BoxGeometry(x, y, z).translate(...piece.center));
    if ("baseboard" in piece) return baseboard(piece, piece.baseboard);
    if (piece.finish === "warm" && y === 0)
      return new PlaneGeometry(x, z)
        .rotateX(Math.PI / 2)
        .translate(...piece.center);
    if (piece.roundedEdge) return roundedEdge(piece, piece.roundedEdge);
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
      if (distant)
        return projectUVs(new BoxGeometry(x, y, z).translate(...piece.center));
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
      const width = Math.max(x, z);
      const yaw =
        x === 0 ? (-piece.end * Math.PI) / 2 : piece.end > 0 ? Math.PI : 0;
      return projectUVs(
        new PlaneGeometry(width, y, Math.ceil(width / 1.5), Math.ceil(y / 1.5))
          .rotateY(yaw)
          .translate(...piece.center),
      );
    }
    // Long, thin rails also need intermediate samples for ceiling reflections.
    // Decal probes need the actual bevels and boundaries, but subdividing
    // the interior for baked lighting adds thousands of coplanar triangles.
    const detailed =
      detail !== "probe" && !["warm", "glass"].includes(piece.finish);
    const thickness = Math.min(x, y, z);
    if (
      thickness >= 0.05 &&
      !["tile", "deck", "lab", "glass", "warm"].includes(piece.finish)
    ) {
      const radius = Math.min(
        piece.finish === "obsidian" ? 0.026 : 0.018,
        thickness * 0.18,
      );
      if (distant && Math.max(x, y, z) < 2)
        return projectUVs(new BoxGeometry(x, y, z).translate(...piece.center));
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
      ? new CylinderGeometry(
          piece.tip,
          piece.base,
          length,
          distant ? Math.min(6, piece.sides) : piece.sides,
        )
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
export function surfaceQuery(rooms: Room[], scope: "trim" | "all") {
  const parts: { box: Box3; piece: Piece; mesh?: Mesh }[] = [];
  for (const room of rooms) {
    // Room.solid and Room.windows share the centre tuple with their collider.
    const solid = new Set(room.colliders.map(({ center }) => center));
    for (const piece of room.pieces) {
      const box = new Box3();
      if ("geometry" in piece) {
        if (scope === "trim") continue;
        if (!piece.geometry.boundingBox) piece.geometry.computeBoundingBox();
        box.copy(piece.geometry.boundingBox!);
      } else if ("center" in piece) {
        if (scope === "trim" && solid.has(piece.center)) continue;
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
      parts.push({ box, piece });
    }
  }
  return (ray: Raycaster, surface?: ImpactSurface) => {
    const area = new Box3().setFromPoints([
      ray.ray.origin,
      ray.ray.at(ray.far, new Vector3()),
    ]);
    let nearest:
      | {
          distance: number;
          point: Vector3;
          normal: Vector3;
          finish: Finish;
          mesh: Mesh;
        }
      | undefined;
    for (const part of parts) {
      if (!part.box.intersectsBox(area)) continue;
      if (surface && impactSurface(part.piece.finish) !== surface) continue;
      const mesh = (part.mesh ??= new Mesh(
        "geometry" in part.piece
          ? part.piece.geometry
          : shape(part.piece, "probe"),
      ));
      const hit = ray.intersectObject(mesh, false)[0];
      if (hit?.face && (!nearest || hit.distance < nearest.distance)) {
        nearest = {
          distance: hit.distance,
          point: hit.point,
          normal: hit.face.normal,
          finish: part.piece.finish,
          mesh,
        };
      }
    }
    return nearest;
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
  return batchPieces(room, room.pieces);
}

export function batchPieces(room: Room, pieces: Piece[], distant = false) {
  const batches = new Map<Finish, BufferGeometry[]>();
  const stoneBias = new Matrix3().makeRotation(0.29);
  for (const piece of pieces) {
    let batch = batches.get(piece.finish);
    if (!batch) batches.set(piece.finish, (batch = []));
    const geometry = shape(piece, distant ? "far" : "near");
    if (piece.finish === "concrete") shadeConcrete(geometry, piece, room);
    // Angle the grain to avoid stacked veins on tall panels and headers.
    if (
      piece.finish === "obsidian" &&
      (room.zone === "court" ||
        "roundedEdge" in piece ||
        ("center" in piece && piece.size[1] >= room.ceiling))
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
