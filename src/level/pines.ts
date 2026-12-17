import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshLambertMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";
import { randomStream } from "./geometry";

// Crown length, half spread, number of whorls and angle of the lower boughs.
// One set of proportions drives both the foreground trees and their silhouettes.
const habits = [
  { base: 0.12, radius: 0.145, tiers: 18, lift: -0.32 },
  { base: 0.35, radius: 0.2, tiers: 12, lift: 0.04 },
  { base: 0.07, radius: 0.204, tiers: 17, lift: -0.46 },
  { base: 0.23, radius: 0.122, tiers: 13, lift: -0.14 },
];
function branches(
  index: number,
  emit: (
    y: number,
    angle: number,
    span: number,
    lift: number,
    shade: number,
  ) => void,
) {
  const { base, radius, tiers, lift } = habits[index];
  const random = randomStream(971 + index * 356);
  for (let i = 0; i < tiers; i++) {
    const t = 1 - (1 - i / tiers) ** 1.32;
    const height = base + (1 - base) * t;
    const reach =
      radius *
      Math.pow(1 - t, 0.69) *
      (0.74 + 0.26 * Math.min(1, t * 8)) *
      (0.86 + 0.24 * random());
    const rotation = random() * Math.PI * 2;
    const count = 5 + Math.floor(random() * 3);
    for (let j = 0; j < count; j++) {
      const angle = rotation + ((j + random() * 0.42) * Math.PI * 2) / count;
      const span = reach * (0.65 + 0.49 * random());
      const slope = lift * (1 - t) + 0.38 * t * t + 0.35 * (random() - 0.5);
      emit(
        height + 0.018 * random(),
        angle,
        span,
        slope,
        (0.6 + 0.4 * t) * (0.7 + 0.5 * random()),
      );
    }
  }
}

// Paint a small cutout once, including the fine sprays that would be expensive
// as geometry. Transparent texels keep a green border through all mip levels.
function needles(fullTree: boolean) {
  const tile = 256,
    height = fullTree ? 512 : 160,
    width = fullTree ? tile * habits.length : tile;
  const pixels = new Uint8Array(width * height * 4);
  const random = randomStream(1009);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 42;
    pixels[i + 1] = 70;
    pixels[i + 2] = 53;
  }
  function stroke(
    x: number,
    y: number,
    dx: number,
    dy: number,
    radius: number,
    light: number,
    bark = false,
  ) {
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
    for (let i = 0; i <= steps; i++) {
      const t = i / (steps || 1);
      const u = Math.round(x + dx * t),
        v = Math.round(y + dy * t);
      const size = Math.floor(radius * (1 - 0.65 * t));
      for (let b = v - size; b <= v + size; b++)
        for (let a = u - size; a <= u + size; a++) {
          if (a < 0 || a >= width || b < 0 || b >= height) continue;
          const k = 4 * (a + b * width);
          pixels[k] = (bark ? 102 : 73) * light;
          pixels[k + 1] = (bark ? 70 : 118) * light;
          pixels[k + 2] = (bark ? 51 : 84) * light;
          pixels[k + 3] = 255;
        }
    }
  }
  if (!fullTree) {
    stroke(2, 80, 244, 0, 3, 0.86, true);
    for (let i = 0; i < 100; i++) {
      const t = 0.025 + 0.93 * random();
      const y =
        (i % 2 ? 1 : -1) * (0.4 + 0.6 * random()) * (1 - t) ** 0.56 * 80;
      const x = 16 + (1 - t) * random() * 70;
      const shade = 0.52 + random() * 0.5 + t * 0.3;
      stroke(t * 244, 80, x, y, 2, shade);
      for (let j = 0; j < 23; j++) {
        const f = random();
        stroke(
          t * 244 + x * f,
          80 + y * f,
          4 + random() * 10,
          y * 0.15 + random() * 15 - 7,
          1,
          shade * (0.72 + 0.43 * random() + 0.25 * f),
        );
      }
    }
  } else {
    for (let i = 0; i < habits.length; i++) {
      const center = (i + 0.5) * tile,
        lean = (random() - 0.5) * 21;
      stroke(center, 0, lean, 503, 4, 0.86, true);
      branches(i, (h, angle, span, lift, shade) => {
        const x = center + lean * h,
          y = 504 * h;
        const dx = Math.cos(angle) * span * 465,
          dy = lift * span * 500;
        stroke(x, y, dx, dy, 1, shade, true);
        // Side shoots brighten as they emerge from the shadow of the crown.
        for (let j = 0; j < 64; j++) {
          const t = random();
          const width = span * (1 - 0.65 * t);
          const u = x + t * dx + width * (random() - 0.5) * 110;
          const v = y + t * dy + width * (random() - 0.5) * 172;
          const gain = shade * (0.55 + random() * 0.54 + t * 0.34);
          stroke(
            x + t * dx,
            y + t * dy,
            u - x - t * dx,
            v - y - t * dy,
            1,
            gain * 0.86,
          );
          stroke(u, v, dx * 0.14, (random() - 0.35) * span * 176, 2, gain);
          stroke(
            u,
            v,
            dx * 0.1 + random() * 8 - 4,
            4 + random() * 7,
            1,
            gain * 1.15,
          );
        }
      });
    }
  }
  const map = new DataTexture(pixels, width, height);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// In the foreground, cross two needle sprays along each branch so a pine
// has depth when approached from the side or seen from above the valley.
function crown(index: number, near: boolean) {
  const points: number[] = [],
    uvs: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  function quad(a: Vector3, b: Vector3, across: Vector3, shade: number) {
    const k = points.length / 3;
    for (const p of [a, b]) {
      for (const s of [-1, 1]) {
        points.push(p.x + s * across.x, p.y + s * across.y, p.z + s * across.z);
        colors.push(shade, shade, shade);
      }
    }
    if (near) uvs.push(0, 0, 0, 1, 1, 0, 1, 1);
    else {
      const u = index / habits.length,
        v = (index + 1) / habits.length;
      uvs.push(u, 0, v, 0, u, 1, v, 1);
    }
    indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  if (near) {
    branches(index, (y, angle, span, lift, shade) => {
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const a = new Vector3(0, y, 0),
        b = new Vector3(c * span, y + lift * span, s * span);
      quad(a, b, new Vector3(-s, 0, c).multiplyScalar(span * 0.48), shade);
      quad(
        a,
        b,
        new Vector3(-lift * c, 1, -lift * s)
          .normalize()
          .multiplyScalar(span * 0.34),
        shade * 0.92,
      );
    });
  } else {
    for (const angle of [0, Math.PI / 2])
      quad(
        new Vector3(),
        new Vector3(0, 1, 0),
        new Vector3(0.25 * Math.cos(angle), 0, 0.25 * Math.sin(angle)),
        1,
      );
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export interface Pine {
  x: number;
  y: number;
  z: number;
  height: number;
  near: boolean;
}
export function plantPines(sites: Pine[]) {
  const random = randomStream(97);
  const meshes: InstancedMesh<BufferGeometry, MeshLambertMaterial>[] = [];
  const materials = [false, true].map(
    (near) =>
      new MeshLambertMaterial({
        map: needles(!near),
        side: DoubleSide,
        alphaTest: near ? 0.29 : 0.34,
        vertexColors: true,
      }),
  );
  const bark = new MeshLambertMaterial({ color: 0x654636 });
  const trunk = new CylinderGeometry(0.002, 0.011, 1, 7, 1, true).translate(
    0,
    0.48,
    0,
  );
  const trunks = new InstancedMesh(
    trunk,
    bark,
    sites.filter((p) => p.near).length,
  );
  meshes.push(trunks);
  const poses = sites.map((site) => {
    const { height: h, x, y, z } = site;
    const width = h * (0.78 + 0.48 * random());
    const transform = new Matrix4()
      .makeRotationY(random() * Math.PI * 2)
      .scale(new Vector3(width, h, width))
      .setPosition(x, y, z);
    const color = new Color()
      .setHSL(0.075 + 0.46 * random(), 0.53, 0.8)
      .multiplyScalar(0.76 + 0.55 * random());
    return {
      near: site.near,
      index: Math.floor(random() * habits.length),
      transform,
      color,
    };
  });
  let stem = 0;
  for (const near of [false, true])
    for (const i of habits.keys()) {
      const batch = poses.filter((p) => p.index === i && p.near === near);
      if (!batch.length) continue;
      const trees = new InstancedMesh(
        crown(i, near),
        materials[Number(near)],
        batch.length,
      );
      batch.forEach(({ transform, color }, j) => {
        trees.setMatrixAt(j, transform);
        trees.setColorAt(j, color);
        if (near) trunks.setMatrixAt(stem++, transform);
      });
      meshes.push(trees);
    }
  return {
    meshes,
    dispose() {
      for (const mesh of meshes) {
        mesh.dispose();
        mesh.geometry.dispose();
      }
      for (const material of [...materials, bark]) {
        material.map?.dispose();
        material.dispose();
      }
    },
  };
}
