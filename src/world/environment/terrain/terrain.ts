import {
  BufferGeometry,
  Color,
  DataTexture,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  Float32BufferAttribute,
  MathUtils,
  type Camera,
} from "three";
import { POOL } from "@/constants/lab";
import { rooms } from "@/world/summit/layout";
import { randomStream } from "@/world/summit/architecture/geometry";
import { plantPines, type Pine } from "./pines";
import { terrainTiles } from "./terrainTiles";
import type { FacilityView } from "@/world/summit/architecture/visibility";

const { lerp, smoothstep } = MathUtils;
export const WATER_Y = -68;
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
    if (windowsOnly && (zone === "range" || zone === "lab")) continue;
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

function distanceToTank(x: number, z: number) {
  return Math.max(
    0,
    Math.abs(x - POOL.x) - POOL.halfX - 4,
    Math.abs(z - POOL.z) - POOL.halfZ - 4,
  );
}
// The summit and the opposite shore are separate meshes in one index
// buffer. Everything between them is open water, with no underwater grid.
function terrainHeight(x: number, z: number) {
  const d = distanceToSlab(x, z);
  const warp = noise(x, z, 53);
  const ground = 1.75 * noise(x, z, 18) + 0.38 * noise(x, z, 6);
  const cliff = smoothstep(d, 5, 139 + 39 * warp);
  const relief = 5 * noise(x, z, 12) + 12 * warp;
  const bank =
    -0.55 + smoothstep(d, 0, 11) * ground + cliff * (WATER_Y - 17 + relief);
  return lerp(
    bank - 1.3 * (1 - smoothstep(distanceToTank(x, z), 0, 5)),
    WATER_Y - 8,
    smoothstep(Math.hypot(x - 6, z + 16), 192, 230),
  );
}

// Broad, irregular spurs run from the divides into the valley. Stretch
// the rock folds downhill so each outcrop continues across radial rows.
function relief(x: number, z: number, r: number) {
  const along = 0.29 + 900 / r;
  const bend = noise(x, z, 280) * 66 + noise(x, z, 104) * 16;
  const u = x * along + bend,
    v = z * along - 0.63 * bend;
  const ridge = (span: number, offset: number) => {
    const n = noise(u + offset, v - offset, span);
    return 0.31 - Math.sqrt(0.0025 + n * n);
  };
  return (
    79 * ridge(117, 515) +
    33 * ridge(58, 84) +
    15 * ridge(26, 909) +
    6 * noise(x, z, 14)
  );
}

// Spend the angular resolution on long, overlapping ridgelines. The
// shoreline, foothills and two divides have independent heights and
// setbacks, with a low saddle between each pair of crests.
const steps = [5, 3, 8, 3, 7, 1];
function mountains(positions: number[], indices: number[], sites: Pine[]) {
  const sectors = 640;
  const start = positions.length / 3;
  const stride = 1 + steps.reduce((a, b) => a + b);
  for (let i = 0; i < sectors; i++) {
    const a = (2 * Math.PI * i) / sectors;
    const u = Math.cos(a),
      v = Math.sin(a);
    const ridge = (span: number, seed: number) =>
      noise(u * 1280 + seed * 841, v * 1280 - seed * 391, span);
    const foot = 19 + 48 * ridge(395, 6) + 24 * ridge(156, 2);
    const summit =
      142 + 97 * ridge(521, 4) + 73 * ridge(328, 8) + 33 * ridge(131, 7);
    const far =
      288 + 121 * ridge(511, 7) + 107 * ridge(285, 2) + 52 * ridge(139, 5);
    const radii = [
      710 + 66 * ridge(307, 1),
      970 + 54 * ridge(271, 2),
      1080 + 32 * ridge(155, 3),
      1280 + 102 * ridge(356, 5),
      1460 + 51 * ridge(195, 2),
      1680 + 88 * ridge(417, 4),
      1810,
    ];
    const heights = [
      WATER_Y - 33,
      foot,
      foot * 0.46 - 14,
      summit,
      64 + 38 * ridge(187, 2),
      far,
      25,
    ];
    for (let band = 0; band < steps.length; band++) {
      for (let j = band === 0 ? 0 : 1; j <= steps[band]; j++) {
        const t = j / steps[band],
          r = lerp(radii[band], radii[band + 1], t);
        const x = r * u,
          z = r * v;
        const grade = lerp(t, smoothstep(t, 0, 1), band < 2 ? 0.71 : 0.23);
        const base = lerp(heights[band], heights[band + 1], grade);
        const rock = smoothstep(r, 1010, 1300);
        const height =
          base + lerp(0.27, 1, rock) * relief(x, z, r) + 11 * noise(x, z, 117);
        const k = positions.length / 3;
        positions.push(x + 6, height, z - 16);
        if (k === start + i * stride) continue;
        const next =
          start + ((i + 1) % sectors) * stride + (k - start - i * stride);
        indices.push(k - 1, next - 1, next, k - 1, next, k);
      }
    }
  }
  // Plant small stands along the actual ridge edges. The meadows in
  // between break up what would otherwise be a very regular picket line.
  const random = randomStream(709);
  for (let i = 0; i < sectors; i++) {
    const a = 3 * (start + i * stride + steps[0]);
    const b = 3 * (start + ((i + 1) % sectors) * stride + steps[0]);
    const grove = noise(positions[a], positions[a + 2], 66);
    const count = Math.floor(3 * smoothstep(grove, -0.51, 0.51) + random());
    for (let j = 0; j < count; j++) {
      const t = (j + random()) / count;
      const y = lerp(positions[a + 1], positions[b + 1], t);
      if (y <= WATER_Y + 8 || y >= 123) continue;
      sites.push({
        x: lerp(positions[a], positions[b], t),
        y: y - 2,
        z: lerp(positions[a + 2], positions[b + 2], t),
        height: 9 + 8 * random() + 3 * grove,
        near: false,
      });
    }
  }
}

// Dense near the glass. A single shared index grid keeps the transitions
// watertight and lets the vertex normals interpolate across every triangle.
function axis(center: number) {
  const half = [];
  for (
    let i = 1.5;
    i < 250;
    i += i < 34 ? 1.65 : i < 74 ? 3.5 : i < 146 ? 6.5 : 13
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
    const veins =
      0.59 * noise(x, z, 8, n / 8) +
      0.28 * noise(x, z, 4, n / 4) +
      0.13 * noise(x, z, 2, n / 2);
    pixels.set([value, 127 + veins * 126, 128 + fleck * 126, 255], i * 4);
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
  const localCount = positions.length / 3;
  const ridgeTrees: Pine[] = [];
  mountains(positions, indices, ridgeTrees);
  const terrain = new BufferGeometry();
  const position = new Float32BufferAttribute(positions, 3);
  terrain.setAttribute("position", position);
  terrain.setIndex(indices);
  terrain.computeVertexNormals();
  const normal = terrain.attributes.normal;
  const meadow = new Color("#969255"),
    fern = new Color("#445f3c"),
    fir = new Color("#153734"),
    shale = new Color("#79736a"),
    granite = new Color("#495561");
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
    if (k < localCount) {
      const patch = noise(x, z, 18) * 0.5 + 0.5;
      c.copy(meadow).lerp(fern, 0.25 + 0.72 * patch);
      c.lerp(fir, 0.77 * smoothstep(-y, 1, 28));
      c.lerp(shale, 1 - smoothstep(up, 0.63, 0.89));
      c.multiplyScalar(1.02 + 0.36 * noise(x, z, 4) + 0.23 * noise(x, z, 1.7));
    } else {
      // Streaks on the cliff faces and broken snow fields. Deep gullies
      // accumulate snow, bare steeper rock shows through the ridges.
      const crag = noise(x, z, 41);
      const drift = noise(x + 190, z, 65);
      const snowLine =
        (y + 52 * drift + 31 * crag - 171) / 285 - (1 - up) * 1.03;
      uvs.setXY(k, snowLine, 1);
      rock.copy(granite).lerp(shale, 0.38 + 0.32 * crag);
      const timber = smoothstep(y + 42 * drift, 62, 147);
      c.copy(fir).lerp(fern, 0.41 + 0.37 * crag);
      c.lerp(rock, Math.max(timber, 1 - smoothstep(up, 0.57, 0.81)));
      c.multiplyScalar(0.95 + 0.34 * noise(x, z, 21) + 0.28 * drift);
    }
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
      const near = window < 18;
      const opening = z > 12 ? Math.abs(x - 6) : Math.abs(z + 20);
      if (window < 36 && opening < 4 + window * 0.12) continue;
      const grove = noise(x + 90, z, 19) + 0.45 * noise(x, z, 7);
      const chance =
        (near ? 0.09 : window < 36 ? 0.23 : 0.91) *
        smoothstep(grove, -0.65, 0.38);
      if (rng() > chance) continue;
      const height = (near ? 5 : 3) + (near ? 7 : 15) * rng();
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
            0.89 *
              (1 -
                smoothstep(
                  Math.hypot(xs[col] - x, zs[row] - z),
                  0,
                  0.41 * height,
                ));
          colors.setXYZ(
            k,
            colors.getX(k) * shade,
            colors.getY(k) * shade,
            colors.getZ(k) * shade,
          );
        }
    }
  const forest = plantPines(sites.concat(ridgeTrees));
  const updateTerrain = terrainTiles(terrain, stride, steps);
  return {
    terrain,
    detail,
    forest: forest.meshes,
    breeze: forest.breeze,
    update(camera: Camera, view: FacilityView) {
      updateTerrain(camera, view);
      forest.update(camera, view);
    },
    dispose() {
      terrain.dispose();
      detail.dispose();
      forest.dispose();
    },
  };
}
