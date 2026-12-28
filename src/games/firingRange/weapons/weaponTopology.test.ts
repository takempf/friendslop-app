import {
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
  type BufferGeometry,
} from "three";
import { expect, it } from "vitest";
import { dragon, drahov, kestrel, raven } from "@/assets/models/sceneModels";
import { cmpParts } from "./cmp";

const maxTilt = Math.cos((72 * Math.PI) / 180);

type Corner = { p: Vector3; n: Vector3; id: number };
type Tri = { ends: Corner[]; axis: Vector3; area: number };

// Reconstruct lands from decoded positions only. Compare to a single seed
// plane so a shallow crown cannot grow one small turn at a time.
function inspectSurfaces(
  tris: Tri[],
  edges: Map<number, number>,
  size: number,
  name: string,
) {
  const packed = name.startsWith("vesper");
  const chordError = packed ? 2e-5 : 1e-6;
  const tolerance = packed ? 0.4 : 0.1;
  // Vesper positions round to 10 µm. Its chords can lose a unit at each end.
  const seen = new Set<Tri>();
  const max = new Vector3(),
    min = new Vector3(),
    r = new Vector3();
  const key = (a: Corner, b: Corner) => a.id * size + b.id;
  const across = (a: Corner, b: Corner) => tris[edges.get(key(b, a)) ?? -1];
  const failures: string[] = [];
  const location = (x: Corner) =>
    x.p.clone().multiplyScalar(1000).round().toArray().join();
  // Compare both ends of a welded edge across UV seams. A fillet can
  // turn a long way across its width without breaking at either rail.
  const rad = Math.PI / 180;
  const creases: string[] = [],
    tilts: string[] = [];
  const minFold = Math.cos(20 * rad),
    maxTiltCos = Math.cos(15 * rad);
  // seams.py ignores edges with less than 0.5 mm² on either side.
  for (const { ends, axis, area } of tris) {
    if (area < 0.5e-6) continue;
    let tilt = 1;
    for (let i = 0; i < 3; i++) {
      const a = ends[i],
        b = ends[(i + 1) % 3];
      tilt = Math.min(tilt, a.n.dot(axis));
      if (a.id >= b.id) continue;
      const other = across(a, b);
      if (!other || other.area < 0.5e-6) continue;
      const fold = axis.dot(other.axis);
      if (fold < minFold) continue;
      for (const c of other.ends) {
        const d = c.id === a.id ? a : c.id === b.id ? b : null;
        if (!d || d.n.dot(c.n) >= Math.cos(6 * rad)) continue;
        const gap = Math.acos(Math.max(-1, d.n.dot(c.n)));
        if (gap > 1.5 * Math.acos(Math.min(1, fold)) + 3 * rad) {
          if (creases.length < 3)
            creases.push(
              "crease " + (gap / rad).toFixed(1) + "° at " + location(d),
            );
          break;
        }
      }
    }
    if (area >= 4e-6 && tilt < maxTiltCos) {
      // Across a turning strip the rail directions span at least the
      // worst tilt and their bisector still follows the face.
      const turning = ends.some((a, i) => {
        const b = ends[(i + 1) % 3];
        return (
          a.n.dot(b.n) <= tilt &&
          r.addVectors(a.n, b.n).normalize().dot(axis) >= maxTiltCos
        );
      });
      if (!turning && tilts.length < 3)
        tilts.push(
          "tilt " +
            (Math.acos(tilt) / rad).toFixed(1) +
            "° at " +
            location(ends[0]),
        );
    }
  }

  const runouts = new Map<Tri, number>();
  const lands = new Map<Tri, { area: number; error: number; faces: Tri[] }>();
  const panels = new Map<number, Tri>();
  const rails = new Map<number, Corner[]>();
  const tangent = new Vector3();
  const work: Tri[] = [];
  for (const seed of tris.toSorted((a, b) => b.area - a.area)) {
    if (seen.has(seed)) continue;
    seen.add(seed);
    work.length = 0;
    work.push(seed);
    const normal = seed.axis;
    const centre = seed.ends[0].p.dot(normal);
    let area = 0;
    max.copy(seed.ends[0].p);
    min.copy(max);
    for (const face of work) {
      area += face.area;
      for (let j = 0; j < 3; j++) {
        const a = face.ends[j],
          b = face.ends[(j + 1) % 3];
        max.max(a.p);
        min.min(a.p);
        const next = across(a, b);
        if (
          next &&
          !seen.has(next) &&
          normal.dot(next.axis) > 0.99999998 &&
          next.ends.every((c) => Math.abs(c.p.dot(normal) - centre) < 3e-7)
        ) {
          seen.add(next);
          work.push(next);
        }
      }
    }

    // A pair of triangles forming a rectangle has equal, bisecting
    // diagonals. Follow both possible extrusion directions.
    if (work.length === 2) {
      for (let j = 0; j < 3; j++) {
        const [a, b, c] = [
          seed.ends[j],
          seed.ends[(j + 1) % 3],
          seed.ends[(j + 2) % 3],
        ];
        if (across(a, b) !== work[1]) continue;
        const d = work[1].ends.find((x) => x.id !== a.id && x.id !== b.id);
        if (!d) continue;
        // A centred trapezoid gives two parallel chords. Check both
        // directions since rectangles may belong to a straight sweep.
        const rectangle =
          r.addVectors(a.p, b.p).sub(c.p).sub(d.p).length() <= 3e-7 &&
          Math.abs(a.p.distanceTo(b.p) - c.p.distanceTo(d.p)) <= 3e-7;
        const corners = [a, d, b, c];
        for (let k = 0; k < 4; k++) {
          const start = corners[k],
            end = corners[(k + 1) % 4];
          const back = corners[(k + 3) % 4],
            far = corners[(k + 2) % 4];
          const id = key(start, end);
          if (rectangle && start.p.distanceTo(end.p) > 0.00025)
            panels.set(id, seed);
          tangent.subVectors(back.p, start.p).normalize();
          r.subVectors(far.p, end.p);
          if (
            rectangle ||
            (r.dot(tangent) > 0 &&
              r.cross(tangent).length() < chordError &&
              Math.abs(
                r
                  .addVectors(far.p, end.p)
                  .sub(start.p)
                  .sub(back.p)
                  .dot(tangent),
              ) <
                2 * chordError)
          )
            rails.set(id, [start, end, back, far]);
        }
      }
    }
    r.subVectors(max, min);
    if (area < 20e-6 || area < 0.004 * Math.max(r.x, r.y, r.z)) continue;
    // Inspect both rails of a station, even when its face is split
    // many times. Compare the depth beyond the rail to the span of
    // the panel to distinguish a continuing curve from narrow trim.
    const rim: {
      next: Tri;
      out: Vector3;
      near: Corner;
      turn: number;
      depth: number;
      continuity: number;
    }[] = [];
    let station = false,
      bent = false;
    const smooth: Vector3[] = [];
    for (const face of work) {
      for (let j = 0; j < 3; j++) {
        const a = face.ends[j],
          b = face.ends[(j + 1) % 3];
        const f = across(a, b);
        if (!f || work.includes(f)) continue;
        const dot = normal.dot(f.axis);
        if (dot < 0.82) continue;
        r.subVectors(b.p, a.p);
        const length = r.length();
        if (f.area > 0.125 * area && work.length <= 2)
          smooth.push(r.clone().normalize());
        if (work.length === 1 || dot > 0.9999999 || length < 0.00009) continue;
        const out = r.clone().normalize().cross(normal);
        const turn = f.axis.dot(out);
        const depth = (2 * f.area) / length;
        // A split across a rail persists at both ends. One endpoint
        // can meet a third surface at a mitre (checked corner by corner above).
        let continuity = -1;
        for (const v of f.ends) {
          if (v.id === a.id) continuity = Math.max(continuity, v.n.dot(a.n));
          if (v.id === b.id) continuity = Math.max(continuity, v.n.dot(b.n));
        }
        for (const edge of rim) {
          if (edge.turn * turn <= 0 || edge.out.dot(out) > -0.82) continue;
          const span = Math.abs(r.subVectors(edge.near.p, a.p).dot(out));
          // A symmetric pair of substantial shoulders can carry a
          // round-over even when each is narrower than a fifth of the span.
          const shoulders =
            Math.abs(turn) > 0.349 &&
            Math.abs(turn - edge.turn) < 0.02 &&
            Math.abs(depth - edge.depth) < 0.0002;
          if (
            span < 0.0015 ||
            Math.min(depth, edge.depth) <
              Math.max(0.0015, (shoulders ? 0.16 : 0.195) * span)
          )
            continue;
          // Deep rolled shoulders also disqualify a plane. Require
          // continuity for gentle bends (about 20 degrees or less).
          station = true;
          const gentle = Math.max(Math.abs(turn), Math.abs(edge.turn)) <= 0.349;
          if (span > 0.004 && (gentle || shoulders))
            for (const next of [edge.next, f])
              runouts.set(next, Math.max(runouts.get(next) ?? 0, area));
          if (!gentle) continue;
          bent ||=
            Math.min(Math.abs(turn), Math.abs(edge.turn)) > Math.sin(2 * rad);
          if (Math.min(continuity, edge.continuity) < Math.cos(rad))
            failures.push(
              "station " +
                location(continuity < edge.continuity ? a : edge.near),
            );
        }
        rim.push({ next: f, out, near: a, turn, depth, continuity });
      }
    }
    if (
      bent &&
      work.every((face) =>
        face.ends.every((v) => normal.dot(v.n) > Math.cos(0.5 * rad)),
      )
    )
      failures.push("locked station " + location(seed.ends[0]));
    if (
      station ||
      (work.length === 1 && smooth.length) ||
      smooth.some((x) => smooth.some((y) => x.dot(y) < -0.8))
    )
      continue;
    // Drahov's bolt elbow is a tapered sweep. Four successive stations
    // have a clipped section, each with two coplanar quads. Flattening
    // those stations breaks the 90° highlight sweep in drahov.test.ts.
    if (
      name === "drahov.Bolt" &&
      work.length === 4 &&
      min.x >= 0.02899 &&
      max.x <= 0.04425 &&
      min.z >= -0.0615 &&
      max.z <= -0.0516 &&
      min.y >= -0.0018 &&
      max.y <= 0.0073 &&
      work.every((face) =>
        face.ends.every(({ p }) => Math.min(p.x - min.x, max.x - p.x) < 1e-6),
      )
    )
      continue;
    let dot = 1;
    for (const face of work)
      for (const v of face.ends) dot = Math.min(dot, normal.dot(v.n));
    const error = (Math.acos(Math.min(1, dot)) * 180) / Math.PI;
    lands.set(seed, { area, error, faces: work.slice() });
  }
  const u = new Vector3(),
    v = new Vector3(),
    w = new Vector3();
  function generator(start: Corner, end: Corner, normalTo?: Vector3) {
    r.subVectors(start.p, end.p).normalize();
    const tilt = Math.max(Math.abs(start.n.dot(r)), Math.abs(end.n.dot(r)));
    const drift =
      (Math.max(
        Math.acos(Math.min(1, start.n.dot(end.n))),
        Math.asin(Math.min(1, tilt)),
      ) *
        180) /
      Math.PI;
    if (drift > 1)
      failures.push("wall " + drift.toFixed(2) + "° at " + location(start));
    if (
      normalTo &&
      Math.max(Math.abs(start.n.dot(normalTo)), Math.abs(end.n.dot(normalTo))) >
        Math.sin(Math.PI / 180)
    )
      failures.push("nonradial wall at " + location(start));
  }
  for (const [a, b, c, d] of rails.values()) {
    const left = rails.get(key(b, a)),
      right = rails.get(key(c, d));
    if (!left || !right) continue;
    // Four successive generators on a regularly sampled arc. Require
    // equal chord lengths, consistent signed turns and a common radius.
    u.subVectors(a.p, left[3].p);
    v.subVectors(c.p, a.p);
    w.subVectors(right[2].p, c.p);
    const length = v.length();
    if (
      length < 0.0001 ||
      Math.abs(u.length() - length) > chordError ||
      Math.abs(w.length() - length) > chordError
    )
      continue;
    u.normalize();
    v.normalize();
    w.normalize();
    const turn = u.dot(v);
    const eps = packed ? Math.min(0.025, chordError / length) : 0.0001;
    if (
      turn < 0.5 ||
      turn > 0.9999 ||
      Math.abs(turn - v.dot(w)) > eps ||
      Math.abs(u.dot(w) - (2 * turn * turn - 1)) > 3 * eps
    )
      continue;
    // Regular arcs on both rims define a turned band. Hex sockets
    // have six intentional flats. Test seven or more sectors per turn.
    const other = b.p.distanceTo(d.p);
    tangent.addVectors(u, v).normalize();
    if (
      turn > 0.55 &&
      other >= 0.0001 &&
      Math.abs(b.p.distanceTo(left[2].p) - other) <= chordError &&
      Math.abs(d.p.distanceTo(right[3].p) - other) <= chordError &&
      (a.n.dot(left[1].n) < Math.cos(rad) ||
        b.n.dot(left[0].n) < Math.cos(rad) ||
        Math.max(Math.abs(a.n.dot(tangent)), Math.abs(b.n.dot(tangent))) >
          Math.sin(rad))
    )
      failures.push("faceted ring at " + location(a));
    const ids = [key(a, b), key(b, a), key(c, d)];
    if (!ids.every((id) => panels.has(id))) continue;
    for (const id of ids) lands.delete(panels.get(id)!);
    // A wall can have no axial drift but still reflect sideways. Its
    // normal must also be perpendicular to the section tangent.
    generator(a, b, tangent);
    generator(left[0], left[1], tangent);
    tangent.addVectors(v, w).normalize();
    generator(c, d, tangent);
    generator(right[0], right[1], tangent);
    generator(left[2], left[3]);
    generator(right[2], right[3]);
  }
  for (const [seed, { area, error, faces }] of lands) {
    // An end panel can be smaller than its parent station and has
    // only one continuing neighbour. Inspect the station border above.
    if (faces.some((f) => (runouts.get(f) ?? 0) * 1.001 >= area)) continue;
    if (error > tolerance)
      failures.push(
        "plane " + error.toFixed(2) + "° at " + location(seed.ends[0]),
      );
  }
  return [...creases, ...tilts, ...failures.slice(0, 4)];
}

function check(mesh: BufferGeometry, vesperGrip: boolean, name: string) {
  const { position, normal, color } = mesh.attributes;
  const ids = mesh.index!.array;
  const points = new Map<string, number>();
  const edges = new Map<number, number>();
  const tris: Tri[] = [];
  const overlay = new Set<number>();
  // Weld only for the edge check. Hard edges and UV islands split vertices.
  const vertices = Array.from({ length: position.count }, (_, i) => {
    const p = new Vector3().fromBufferAttribute(position, i);
    const n = new Vector3().fromBufferAttribute(normal, i).normalize();
    const { x, y, z } = p.clone().multiplyScalar(1e6).round();
    const key = [x, y, z].join();
    if (!points.has(key)) points.set(key, points.size);
    const id = points.get(key)!;
    // Single-sided receiver ink and rubber traction patches have borders.
    if (
      mesh === drahov.Body &&
      x === 30096 &&
      z >= -182000 &&
      z <= -140000 &&
      n.x > 0.999
    )
      overlay.add(id);
    if (
      vesperGrip &&
      y <= -51000 &&
      y >= -155000 &&
      Math.round(color.getX(i) * 255) === 8 &&
      Math.round(color.getY(i) * 255) === 10 &&
      Math.round(color.getZ(i) * 255) === 12
    )
      overlay.add(id);
    return { p, n, id };
  });
  const size = points.size;
  let duplicate = 0;
  function edge(i: number, j: number) {
    const key = i * size + j;
    if (edges.has(key)) duplicate++;
    edges.set(key, tris.length);
  }

  const ab = new Vector3(),
    ac = new Vector3(),
    face = new Vector3();
  let degenerate = 0,
    badNormals = 0,
    slivers = 0;
  for (let k = 0; k < ids.length; k += 3) {
    const a = vertices[ids[k]],
      b = vertices[ids[k + 1]],
      c = vertices[ids[k + 2]];
    edge(a.id, b.id);
    edge(b.id, c.id);
    edge(c.id, a.id);
    face.crossVectors(ab.subVectors(b.p, a.p), ac.subVectors(c.p, a.p));
    const twiceArea = face.length();
    if (!(twiceArea >= 2e-11)) {
      degenerate++;
      continue;
    }
    face.divideScalar(twiceArea);
    tris.push({ ends: [a, b, c], axis: face.clone(), area: twiceArea / 2 });
    if (!(Math.min(a.n.dot(face), b.n.dot(face), c.n.dot(face)) >= maxTilt))
      badNormals++;
    // A long straight bevel may have a large change across its width.
    // Look for a >45° swing along every edge at least half the longest.
    const x = ab.lengthSq(),
      y = ac.lengthSq(),
      z = b.p.distanceToSquared(c.p);
    const longest = Math.max(x, y, z);
    const cutoff = longest / 4;
    if (
      longest > 30 * twiceArea &&
      (x < cutoff || a.n.dot(b.n) < Math.SQRT1_2) &&
      (y < cutoff || a.n.dot(c.n) < Math.SQRT1_2) &&
      (z < cutoff || b.n.dot(c.n) < Math.SQRT1_2)
    )
      slivers++;
  }
  let open = 0,
    outline = 0;
  for (const key of edges.keys()) {
    const reverse = (key % size) * size + Math.floor(key / size);
    if (edges.has(reverse)) continue;
    if (overlay.has(key % size) && overlay.has(reverse % size)) outline++;
    else open++;
  }
  return {
    surfaces: degenerate ? [] : inspectSurfaces(tris, edges, size, name),
    degenerate,
    badNormals,
    slivers,
    duplicate,
    open,
    outline,
  };
}

const { body, magazine, trigger, bolt, distant } = cmpParts();
const vesper = { body, magazine, trigger, bolt, distant };

it.each(Object.entries({ kestrel, raven, drahov, dragon, vesper }))(
  "checks both levels of %s for broken surfaces and shading",
  (name, parts) => {
    for (const [part, mesh] of Object.entries(parts)) {
      const outline = mesh === drahov.Body ? 373 : mesh === body ? 764 : 0;
      expect
        .soft(check(mesh, mesh === body, name + "." + part), name + "." + part)
        .toEqual({
          surfaces: [],
          degenerate: 0,
          badNormals: 0,
          slivers: 0,
          duplicate: 0,
          open: 0,
          outline,
        });
    }
  },
);

// Finish regions in source pixels, with V measured from the image top.
// Check the three actual corners before welding. A shared position can legitimately
// have several UVs, but one triangle must stay in a single painted region.
function kestrelChart(u: number, v: number) {
  const x = 1024 * u,
    y = 1024 * v;
  if (!(x >= 0 && x < 1024 && y >= 0 && y < 1024)) return -1;
  if (x >= 925 && y >= 106 && y <= 170) return "flute";
  if (y < 200) return 0; // Inscription
  if (y < 351) return 1; // Frame
  if (x < 512) return y < 410 && x >= 244 && x < 483 ? 2 : 3; // Vent and grip
  if (y < 530) return "cylinder";
  if (y < 736) {
    if (x < 720) return 5;
    if (x < 894) return 6;
    return y < 656 ? 7 : 8;
  }
  if (y < 880) return x < 662 ? 9 : x < 816 ? 10 : 11;
  // Eight columns of alloy swatches, beside the grip insert.
  if (x >= 912) return 12;
  return 13 + Math.floor((x - 512) / 50) + 8 * Math.floor((y - 880) / 48);
}

function dragonChart(u: number, v: number) {
  const x = 1536 * u,
    y = 1024 * v;
  if (!(x >= 0 && x < 1536 && y >= 0 && y < 1024)) return -1;
  if (y >= 640) return x < 704 ? 0 : x < 1344 ? 1 : 2; // Stock, shell, stamp
  if (x < 1024) return y < 400 ? 3 : 4;
  return y < 256 ? 5 : y < 512 ? 6 : 7;
}

function finishStrip(rows: number, rubber = false) {
  return (u: number, v: number) => {
    // U repeats. Raven's three adjoining rubber strips share one grain field.
    if (!Number.isFinite(u) || !(v >= 0 && v < 1)) return -1;
    const band = Math.floor(v * rows);
    return rubber && band >= 4 && band <= 6 ? 4 : band;
  };
}

it("keeps every near and distant triangle inside one finish chart", () => {
  const errors: string[] = [];
  for (const [gun, kit, chart] of [
    ["kestrel", kestrel, kestrelChart],
    ["dragon", dragon, dragonChart],
    ["drahov", drahov, finishStrip(8)],
    ["raven", raven, finishStrip(8, true)],
    ["vesper", vesper, finishStrip(14)],
  ] as const) {
    for (const [name, mesh] of Object.entries(kit)) {
      const { uv } = mesh.attributes;
      const ids = mesh.index!.array;
      for (let i = 0; i < ids.length; i += 3) {
        const a = ids[i],
          b = ids[i + 1],
          c = ids[i + 2];
        const u = uv.getX(a),
          v = uv.getX(b),
          w = uv.getX(c);
        const region = chart(u, uv.getY(a));
        const width = Math.max(u, v, w) - Math.min(u, v, w);
        if (
          region === -1 ||
          region !== chart(v, uv.getY(b)) ||
          region !== chart(w, uv.getY(c)) ||
          // Opposite ends of a wrap share a finish. A sector cannot
          // cross half of the 512 px drum or 64 px flute strip.
          (region === "cylinder" && width > 256 / 1024) ||
          (region === "flute" && width > 32 / 1024)
        )
          errors.push(`${gun}.${name} #${i / 3} (${a}, ${b}, ${c})`);
      }
    }
  }
  expect(errors).toEqual([]);
});

// Trace the exported smooth normals along uninterrupted lands. A crease or
// alternating diagonals show up as a sudden change in the rate of turning.
// Coordinates and arc lengths here are in millimetres.
function worstJump(
  body: BufferGeometry,
  y: number,
  z: number,
  toY: number,
  toZ: number,
  steps: number,
) {
  const mesh = new Mesh(body, new MeshBasicMaterial());
  const cast = new Raycaster();
  cast.ray.direction.set(1, 0, 0);
  let worst = 0;
  let previous: Vector3 | undefined;
  let rate: Vector3 | undefined;
  let point: Vector3 | undefined;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    cast.ray.origin.set(
      -0.1,
      (y + (toY - y) * t) / 1000,
      (z + (toZ - z) * t) / 1000,
    );
    const hit = cast.intersectObject(mesh, false)[0];
    if (!hit?.normal)
      throw new Error("Missing side at " + cast.ray.origin.toArray().join());
    const n = hit.normal.normalize();
    if (previous && point) {
      const next = n
        .clone()
        .sub(previous)
        .multiplyScalar(180 / Math.PI / (1000 * point.distanceTo(hit.point)));
      if (rate) worst = Math.max(worst, next.distanceTo(rate));
      rate = next;
    }
    previous = n;
    point = hit.point;
  }
  mesh.material.dispose();
  return worst;
}

it("keeps adjacent normal slopes continuous across the side, palms and stocks", () => {
  expect(worstJump(kestrel.Body, 15, -91, 15, -59, 16)).toBeLessThan(0.24);
  expect(worstJump(kestrel.Body, -38, 32, -111, 49, 37)).toBeLessThan(0.33);
  expect(worstJump(raven.Body, -25, 48, -115, 72, 45)).toBeLessThan(0.3);
  expect(worstJump(raven.Body, -54, 36, -98, 49, 22)).toBeLessThan(1);
  expect(worstJump(drahov.Body, -46, 160, -70, 246, 34)).toBeLessThan(0.03);
  expect(worstJump(drahov.Body, -47, 106, -47, 127, 14)).toBeLessThan(0.2);
  expect(worstJump(dragon.Body, -10, 125, -18, 247, 61)).toBeLessThan(0.055);
  expect(worstJump(dragon.Body, -20, 283, -52, 288, 16)).toBeLessThan(0.01);
});

// Orthographic depth buffer at four samples/mm. Include occlusion, UV splits
// and interpolation inside the exported triangles, independent of authoring IDs.
function sideField(mesh: BufferGeometry, side: number) {
  // Four samples per mm, including the 3 mm margin around each window.
  const origin = new Vector3(0, 160, 560);
  const stride = 760,
    height = 320;
  const n = new Vector3();
  const depth = new Float64Array(height * stride).fill(-Infinity);
  const field = [0, 1, 2].map(() => new Float64Array(depth.length));
  const points = Array.from(
    { length: mesh.attributes.position.count },
    (_, i) => ({
      p: new Vector3()
        .fromBufferAttribute(mesh.attributes.position, i)
        .multiplyScalar(4000)
        .add(origin),
      n: new Vector3()
        .fromBufferAttribute(mesh.attributes.normal, i)
        .normalize(),
    }),
  );
  const index = mesh.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => points[index.getX(i + j)]);
    const u = b.p.clone().sub(a.p),
      v = c.p.clone().sub(a.p);
    const det = u.y * v.z - u.z * v.y;
    if (det * side <= 0) continue;
    const lo = a.p.clone().min(b.p).min(c.p).ceil();
    const hi = a.p.clone().max(b.p).max(c.p).floor();
    for (let z = Math.max(0, lo.z); z <= Math.min(stride - 1, hi.z); z++)
      for (let y = Math.max(0, lo.y); y <= Math.min(height - 1, hi.y); y++) {
        const j = ((y - a.p.y) * v.z - (z - a.p.z) * v.y) / det;
        const k = ((z - a.p.z) * u.y - (y - a.p.y) * u.z) / det;
        if (Math.min(j, k, 1 - j - k) < -1e-6) continue;
        const x = side * (a.p.x + j * u.x + k * v.x),
          at = y * stride + z;
        if (x <= depth[at]) continue;
        depth[at] = x;
        n.copy(a.n)
          .multiplyScalar(1 - j - k)
          .addScaledVector(b.n, j)
          .addScaledVector(c.n, k)
          .normalize();
        field[0][at] = n.x;
        field[1][at] = n.y;
        field[2][at] = n.z;
      }
  }
  return { field, depth, stride, origin };
}

// RMS residual after removing a quadratic trend over a 6 mm square.
// The six basis functions are orthogonal on the 9 × 9 lattice, so only
// six dot products per component are needed. Omit steps and real folds.
function waviness(
  { field, depth, stride, origin }: ReturnType<typeof sideField>,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
) {
  let sum = 0,
    count = 0;
  const cos = Math.cos((12 * Math.PI) / 180);
  for (let y = y0 * 4 + origin.y; y < y1 * 4 + origin.y; y += 2) {
    centers: for (let z = z0 * 4 + origin.z; z < z1 * 4 + origin.z; z += 2) {
      const c = y * stride + z;
      let low = Infinity,
        high = -Infinity;
      for (let j = -4; j <= 4; j++)
        for (let i = -4; i <= 4; i++) {
          const at = c + 3 * (j * stride + i);
          low = Math.min(low, depth[at]);
          high = Math.max(high, depth[at]);
          if (
            low === -Infinity ||
            high - low > 24 ||
            field[0][c] * field[0][at] +
              field[1][c] * field[1][at] +
              field[2][c] * field[2][at] <
              cos
          )
            continue centers;
        }
      let residual = 81;
      for (const channel of field) {
        let a = 0,
          b = 0,
          d = 0,
          e = 0,
          f = 0,
          g = 0;
        for (let j = -4; j <= 4; j++)
          for (let i = -4; i <= 4; i++) {
            const n = channel[c + 3 * (j * stride + i)];
            a += n;
            b += n * i;
            d += n * j;
            e += n * i * j;
            f += n * (i * i - 20 / 3);
            g += n * (j * j - 20 / 3);
          }
        residual -=
          (a * a) / 81 +
          (b * b + d * d) / 540 +
          (e * e) / 3600 +
          (f * f + g * g) / 2772;
      }
      sum += (Math.sqrt(Math.max(0, residual) / 81) * 180) / Math.PI;
      count++;
    }
  }
  expect(count).toBeGreaterThan(3000);
  return sum / count;
}

it.each([-1, 1])(
  "keeps Kestrel side %i calm across the window and shield",
  (side) => {
    const field = sideField(kestrel.Body, side);
    expect.soft(waviness(field, -125, -62, -5, 36)).toBeLessThanOrEqual(0.15);
    expect.soft(waviness(field, -20, 45, -22, 34)).toBeLessThanOrEqual(0.15);
  },
);
