import {
  BufferGeometry,
  Color,
  DataTexture,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  Float32BufferAttribute,
  MathUtils,
} from "three";
import { rooms } from "./layout";
import { randomStream } from "./geometry";
import { plantPines, type Pine } from "./pines";

const { lerp, smoothstep } = MathUtils;
export const WATER_Y = -16;
const random = randomStream(742);
const lattice = Float32Array.from(
  { length: 128 * 128 },
  () => random() * 2 - 1,
);
const at = (x: number, z: number, mask = 127) =>
  lattice[(x & mask) + 128 * (z & mask)];
function noise(x: number, z: number, period: number, cells = 128) {
  const mask = cells - 1;
  x = x / period + 34.7;
  z = z / period + 11.1;
  const i = Math.floor(x),
    j = Math.floor(z);
  const u = smoothstep(x - i, 0, 1),
    v = smoothstep(z - j, 0, 1);
  return lerp(
    lerp(at(i, j, mask), at(i + 1, j, mask), u),
    lerp(at(i, j + 1, mask), at(i + 1, j + 1, mask), u),
    v,
  );
}

function distanceToSlab(x: number, z: number, windowsOnly = false) {
  let closest = Infinity;
  for (const {
    floor: { center, size },
    zone,
  } of rooms) {
    if (windowsOnly && zone === "range") continue;
    closest = Math.min(
      closest,
      Math.hypot(
        Math.max(0, Math.abs(x - center[0]) - size[0] / 2),
        Math.max(0, Math.abs(z - center[2]) - size[2] / 2),
      ),
    );
  }
  return closest;
}

// A wooded shelf falls away to the lake. Warp the two higher ridgelines
// independently to open up sight lines through the passes between them.
function terrainHeight(x: number, z: number) {
  const d = distanceToSlab(x, z);
  const shelf =
    -0.55 +
    smoothstep(d, 0, 8) * (0.88 * noise(x, z, 12) + 0.24 * noise(x, z, 4));
  const r = Math.hypot(x - 6, z + 17);
  const warp = noise(x, z, 73),
    detail = noise(x, z, 25);
  const shore = -21 + 6 * warp + 3 * detail + noise(x, z, 9);
  const hill = 1 - smoothstep(Math.abs(r + 35 * warp - 141), 0, 63);
  const crest =
    1 - smoothstep(Math.abs(r + 41 * noise(x + 55, z, 104) - 258), 0, 113);
  const ridge = 1 - Math.abs(noise(x - z * 0.38, z, 82));
  const height =
    shore +
    hill * (28 + 18 * warp + 8 * detail) +
    crest *
      (53 +
        47 * smoothstep(ridge, 0.16, 1) +
        15 * detail +
        5 * noise(x, z, 13));
  return lerp(shelf, height, smoothstep(d, 5, 58 + 9 * warp));
}

// Dense near the glass. A single shared index grid keeps the transitions
// watertight and lets the vertex normals interpolate across every triangle.
function axis(center: number) {
  const half = [];
  for (
    let i = 1.5;
    i < 520;
    i += i < 40 ? 1.5 : i < 100 ? 3 : i < 200 ? 6 : i < 320 ? 10 : 16
  )
    half.push(i);
  return [...half.map((i) => -i).reverse(), 0, ...half].map((x) => x + center);
}

// Wrap each frequency at the same boundary for a seamless ground texture.
function groundDetail() {
  const n = 128;
  const pixels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = i % n,
      z = Math.floor(i / n);
    const fleck =
      at(x, z) * 0.48 +
      noise(x, z, 2, n / 2) * 0.25 +
      noise(x, z, 4, n / 4) * 0.15 +
      noise(x, z, 8, n / 8) * 0.12;
    const value = 203 + 50 * fleck;
    pixels.set([value, value, value, 255], i * 4);
  }
  const map = new DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function createLandscape() {
  const xs = axis(6),
    zs = axis(-16),
    stride = xs.length;
  const positions: number[] = [],
    indices: number[] = [];
  for (const z of zs)
    for (const x of xs) positions.push(x, terrainHeight(x, z), z);
  for (let j = 1; j < zs.length; j++)
    for (let i = 1; i < stride; i++) {
      const a = (j - 1) * stride + i - 1;
      indices.push(a, a + stride, a + stride + 1, a, a + stride + 1, a + 1);
    }
  const terrain = new BufferGeometry();
  const position = new Float32BufferAttribute(positions, 3);
  terrain.setAttribute("position", position);
  terrain.setIndex(indices);
  terrain.computeVertexNormals();
  const normal = terrain.attributes.normal;
  const meadow = new Color("#839551"),
    fern = new Color("#426343"),
    shale = new Color("#777873"),
    granite = new Color("#536373"),
    snow = new Color("#e8f1fc");
  const colors = new Float32BufferAttribute(
    new Float32Array(positions.length),
    3,
  );
  const uvs = new Float32BufferAttribute(
    new Float32Array(position.count * 2),
    2,
  );
  const c = new Color(),
    rock = new Color();
  for (let k = 0; k < position.count; k++) {
    const x = position.getX(k),
      z = position.getZ(k),
      y = position.getY(k),
      up = normal.getY(k);
    uvs.setXY(k, (x + y * 0.36) / 9, (z + y * 0.23) / 9);
    const patch = noise(x, z, 18) * 0.5 + 0.5;
    const far = smoothstep(Math.hypot(x, z + 16), 35, 175);
    rock.copy(shale).lerp(granite, far);
    c.copy(meadow).lerp(fern, 0.68 * patch + 0.3 * far);
    c.lerp(
      rock,
      Math.max(
        1 - smoothstep(up, 0.62, 0.91),
        smoothstep(y + patch * 15, 16, 48),
      ),
    );
    c.lerp(
      snow,
      smoothstep(y + 17 * patch, 46, 71) * smoothstep(up, 0.25, 0.8),
    );
    c.multiplyScalar(1.1 + 0.32 * noise(x, z, 4) + 0.17 * noise(x, z, 1.7));
    colors.setXYZ(k, c.r, c.g, c.b);
  }
  terrain.setAttribute("color", colors);
  terrain.setAttribute("uv", uvs);
  const detail = groundDetail();

  // Plant in clusters on the actual surface, using the same diagonal as
  // the index buffer. Cut clearings facing the lake and the atrium windows.
  const sites: Pine[] = [];
  const rng = randomStream(617);
  for (let j = 1; j < zs.length; j++)
    for (let i = 1; i < stride; i++) {
      const u = 0.12 + 0.76 * rng(),
        v = 0.12 + 0.76 * rng();
      const x = lerp(xs[i - 1], xs[i], u),
        z = lerp(zs[j - 1], zs[j], v);
      const d = distanceToSlab(x, z);
      if (d < 5 || d > 172) continue;
      const a = (j - 1) * stride + i - 1;
      const y =
        position.getY(a) * (1 - Math.max(u, v)) +
        position.getY(a + (u > v ? 1 : stride)) * Math.abs(u - v) +
        position.getY(a + stride + 1) * Math.min(u, v);
      if (y < WATER_Y + 0.55 || y > 31 || normal.getY(a) < 0.66) continue;
      const window = distanceToSlab(x, z, true);
      const near = window < 24;
      const opening = z > 12 ? Math.abs(x - 6) : Math.abs(z + 20);
      if (window < 40 && opening < 5 + window * 0.14) continue;
      const grove = noise(x + 90, z, 19) + 0.45 * noise(x, z, 7);
      const chance =
        (near ? 0.093 : window < 57 ? 0.21 : 0.72) *
        smoothstep(grove, -0.65, 0.38);
      if (rng() > chance) continue;
      const height = (near ? 4.5 : 5) + (near ? 8 : 11) * rng();
      sites.push({ x, y: y - 0.18, z, height, near });
      // Small baked contact pools keep roots grounded without shadow draws.
      for (
        let row = Math.max(j - 3, 0);
        row <= Math.min(j + 2, zs.length - 1);
        row++
      )
        for (
          let col = Math.max(i - 3, 0);
          col <= Math.min(i + 2, stride - 1);
          col++
        ) {
          const k = row * stride + col;
          const shade =
            1 -
            0.62 *
              (1 -
                smoothstep(
                  Math.hypot(xs[col] - x, zs[row] - z),
                  0,
                  0.32 * height,
                ));
          colors.setXYZ(
            k,
            colors.getX(k) * shade,
            colors.getY(k) * shade,
            colors.getZ(k) * shade,
          );
        }
    }
  const forest = plantPines(sites);
  return {
    terrain,
    detail,
    forest: forest.meshes,
    dispose() {
      terrain.dispose();
      detail.dispose();
      forest.dispose();
    },
  };
}
