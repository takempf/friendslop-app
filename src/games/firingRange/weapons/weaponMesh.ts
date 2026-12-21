import {
  BufferGeometry,
  CircleGeometry,
  DataTexture,
  Float32BufferAttribute,
  LatheGeometry,
  LinearFilter,
  Vector2,
} from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Assembly } from "@/engine/rendering/assembly";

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
  silver: ["#d7dad9", 0.335, 0.88, 0.039],
  chamber: ["#c2c7ca", 0.32, 0.9, 0.036],
  obsidian: ["#1b3339", 0.49, 0.12, 0.95],
  graphite: ["#25393e", 0.42, 0.43, 0.24],
  gold: ["#e9af4c", 0.28, 0.82, 0.1],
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
      let relief = noise,
        polish = rough + noise * 0.26;
      const x = j % width,
        y = Math.floor(j / width);
      if (key === "obsidian") {
        // Uneven, broken ripples beneath the fine stipple of the grip.
        const ripple =
          Math.sin(x * 0.26 + Math.sin(y * 0.51)) *
          Math.sin(y * 0.37 - x * 0.16);
        relief = noise * 0.72 + ripple * 0.18;
        polish += ripple * 0.1;
      }
      if (key === "silver") {
        // Lengthwise brush marks. Group tiny pits along contact edges and
        // at the mouth of the port, leaving the broad flats clean.
        polish += 0.007 * Math.sin(128 * y);
        const edge = Math.min(
          Math.abs(y - 13),
          Math.abs(y - 83),
          Math.abs(x - 16),
          Math.abs(x - 218),
        );
        if (
          edge < 2.2 &&
          Math.sin(x * 0.32 + y * 0.29) > 0.42 &&
          noise > 0.009
        ) {
          relief -= 0.18;
          polish += 0.18;
        }
      }
      pixels.set(
        [128 + relief * 220, 255 * polish, 255 * metal, 255],
        (i * width * rows + j) * 4,
      );
    }
  });
  const map = new DataTexture(pixels, width, height);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// The ejected brass is still a procedural surface of revolution.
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

  turned(
    surface: Surface,
    y: number,
    profile: [z: number, radius: number][],
    x = 0,
    sides?: number,
  ) {
    // Terminate at the axis with a fan. Revolving a zero-radius ring would
    // leave collapsed triangles with undefined normals on the end face.
    const segments =
      sides ?? (Math.max(...profile.map(([, r]) => r)) < 5 ? 12 : 24);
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
  finish() {
    return this.batch.finish().scale(0.001, 0.001, 0.001);
  }
}
