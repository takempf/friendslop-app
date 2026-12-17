import {
  BufferGeometry,
  CircleGeometry,
  DataTexture,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  LinearFilter,
  Shape,
  ShapeUtils,
  Vector2,
} from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Assembly } from "./assembly";

// RGB packs height, roughness and metalness. One small procedural atlas lets
// different finishes meet along a bevel without splitting the draw call.
const surfaces = {
  recess: ["#0c1016", 0.81, 0.07, 0],
  rubber: ["#202127", 0.82, 0.01, 1],
  shell: ["#252b33", 0.32, 0.08, 0.16],
  carbon: ["#373e46", 0.47, 0.18, 0.34],
  iron: ["#30353c", 0.42, 0.72, 0.16],
  steel: ["#616b77", 0.32, 0.8, 0.12],
  bronze: ["#756650", 0.4, 0.76, 0.18],
  chrome: ["#eff5ff", 0.16, 1, 0.07],
  satin: ["#a1acba", 0.29, 0.88, 0.12],
  paint: ["#ff7031", 0.5, 0.09, 0],
  sight: ["#deffe7", 0.4, 0, 0],
} as const;
type Surface = keyof typeof surfaces;
const finishes = Object.keys(surfaces) as Surface[];

export function finishMap() {
  const width = 256,
    rows = 96,
    height = rows * finishes.length;
  const pixels = new Uint8Array(width * height * 4);
  let seed = 731;
  finishes.forEach((key, i) => {
    const [, rough, metal, grain] = surfaces[key];
    for (let j = 0; j < width * rows; j++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = (seed / 4294967296 - 0.5) * grain;
      pixels.set(
        [128 + noise * 220, 255 * (rough + noise * 0.26), 255 * metal, 255],
        (i * width * rows + j) * 4,
      );
    }
  });
  const map = new DataTexture(pixels, width, height);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Art coordinates are millimetres. Side outlines run from muzzle (-Z) to heel
// (+Z). Four coordinates denote a quadratic control point and end point.
type Outline = ([number, number] | [number, number, number, number])[];
export function shape(points: Outline, holes: Shape[] = []) {
  const path = new Shape();
  path.moveTo(points[0][0], points[0][1]);
  for (const p of points.slice(1))
    if (p.length === 2) path.lineTo(...p);
    else path.quadraticCurveTo(...p);
  path.closePath();
  path.holes = holes;
  return path;
}

export function slot(
  x: number,
  y: number,
  w: number,
  h: number,
  r = Math.min(w, h) * 0.45,
) {
  return shape([
    [x + r, y],
    [x + w - r, y],
    [x + w, y, x + w, y + r],
    [x + w, y + h - r],
    [x + w, y + h, x + w - r, y + h],
    [x + r, y + h],
    [x, y + h, x, y + h - r],
    [x, y + r],
    [x, y, x + r, y],
  ]);
}

// A single continuous skin across a series of bevelled cross sections.
type Station = [
  z: number,
  halfWidth: number,
  low: number,
  high: number,
  corner: number,
];
function section([, w, b, t, r]: Station) {
  return [
    [w - r, b],
    [w, b + r],
    [w, t - r],
    [w - r, t],
    [-w + r, t],
    [-w, t - r],
    [-w, b + r],
    [-w + r, b],
  ];
}

export class WeaponMesh {
  private batch = new Assembly();
  private add(surface: Surface, geometry: BufferGeometry) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const { position: p, normal: n } = g.attributes;
    const uv = new Float32BufferAttribute(new Float32Array(p.count * 2), 2);
    const band = finishes.indexOf(surface);
    // Planar projection per face, padded on all four sides of each swatch.
    for (let i = 0; i < p.count; i += 3) {
      const end = Math.abs(n.getZ(i)) > 0.7,
        top = Math.abs(n.getY(i)) > 0.7;
      for (let j = i; j < i + 3; j++) {
        const u = end ? p.getX(j) * 4 : p.getZ(j);
        const v = top ? p.getX(j) * 3 : p.getY(j);
        uv.setXY(j, 0.61 + u / 960, (band + 0.67 + v / 350) / finishes.length);
      }
    }
    g.setAttribute("uv", uv);
    this.batch.part(surfaces[surface][0], g);
  }

  shell(surface: Surface, stations: Station[], profile = section) {
    const positions: number[] = [],
      indices: number[] = [];
    stations.forEach((station, i) => {
      const contour = profile(station);
      const size = contour.length,
        first = i * size;
      contour.forEach(([x, y], j) => {
        positions.push(x, y, station[0]);
        if (!i) return;
        const a = first + j,
          b = first + ((j + 1) % size);
        indices.push(a - size, b - size, b, a - size, b, a);
      });
      if (i === 0 || i === stations.length - 1) {
        const cap = ShapeUtils.triangulateShape(
          contour.map(([x, y]) => new Vector2(x, y)),
          [],
        );
        for (const [a, b, c] of cap)
          indices.push(first + a, first + (i ? b : c), first + (i ? c : b));
      }
    });
    const skin = new BufferGeometry();
    skin.setAttribute("position", new Float32BufferAttribute(positions, 3));
    skin.setIndex(indices);
    this.add(surface, toCreasedNormals(skin, 0.66));
  }

  // The path describes the flat face. The bevel grows around that path.
  private extrude(path: Shape, depth: number, edge: number) {
    return new ExtrudeGeometry(path, {
      depth: depth - 2 * edge,
      bevelEnabled: edge > 0,
      bevelSize: edge,
      bevelThickness: edge,
      bevelSegments: edge < 0.9 ? 1 : 2,
      curveSegments: edge < 0.9 ? 3 : 5,
    }).translate(0, 0, edge - depth / 2);
  }
  side(surface: Surface, path: Shape, width: number, edge = 1, x = 0) {
    this.add(
      surface,
      this.extrude(path, width, edge)
        .rotateY(-Math.PI / 2)
        .translate(x, 0, 0),
    );
  }
  rear(surface: Surface, path: Shape, depth: number, z: number, edge = 0.5) {
    this.add(surface, this.extrude(path, depth, edge).translate(0, 0, z));
  }

  top(surface: Surface, path: Shape, depth: number, y: number, edge = 0.5) {
    this.add(
      surface,
      this.extrude(path, depth, edge)
        .rotateX(Math.PI / 2)
        .translate(0, y, 0),
    );
  }

  turned(
    surface: Surface,
    y: number,
    profile: [z: number, radius: number][],
    x = 0,
  ) {
    // Terminate at the axis with a fan. Revolving a zero-radius ring would
    // leave collapsed triangles with undefined normals on the end face.
    const segments = Math.max(...profile.map(([, r]) => r)) < 5 ? 12 : 24;
    if (profile[0][1] === 0) {
      this.add(
        surface,
        new CircleGeometry(profile[1][1], segments)
          .rotateY(Math.PI)
          .translate(x, y, profile[0][0]),
      );
      profile = profile.slice(1);
    }
    if (profile.at(-1)![1] === 0) {
      this.add(
        surface,
        new CircleGeometry(profile.at(-2)![1], segments).translate(
          x,
          y,
          profile.at(-1)![0],
        ),
      );
      profile = profile.slice(0, -1);
    }
    if (profile.length < 2) return;
    const g = new LatheGeometry(
      profile.map(([z, r]) => new Vector2(r, z)),
      segments,
    );
    this.add(
      surface,
      toCreasedNormals(g, 0.75)
        .rotateX(Math.PI / 2)
        .translate(x, y, 0),
    );
  }
  // Recessed hubs have a rolled lip and a dark centre.
  pin(z: number, y: number, x: number, r = 3) {
    const path = new Shape();
    path.absarc(z, y, r, 0, Math.PI * 2, false);
    const socket = new Shape();
    socket.absarc(z, y, r * 0.55, 0, Math.PI * 2, false);
    path.holes.push(socket);
    this.side("steel", path, 1.5, 0.24, x);
    this.side("recess", socket, 1, 0.1, x);
  }

  finish() {
    return this.batch.finish().scale(0.001, 0.001, 0.001);
  }
}
