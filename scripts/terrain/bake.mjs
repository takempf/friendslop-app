// Bake the selected run. Keep the simulation and all raw grids out of the client.
import { readFileSync, writeFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry, Color, Vector3 } from "three";
import {
  n,
  mid,
  step,
  mix,
  clamp,
  smooth,
  variation,
  randomStream,
} from "./grid.mjs";
import { scenarios } from "./cases.mjs";
import {
  terrainGrid,
  ventStart,
  rimStart,
  WATER_Y,
  windowX,
  windowZ,
  depthSize,
  lakeWidth,
  basinZ,
} from "../../src/world/environment/terrain/grid.ts";

const source = "media/caldera/runs/09/";
const report = JSON.parse(readFileSync(source + "result.json", "utf8"));
if (
  report.n !== n ||
  report.step !== step ||
  JSON.stringify(report.settings) !==
    JSON.stringify(scenarios.find((s) => s.id === "09"))
)
  throw Error(
    "Regenerate Broken Crescent with node scripts/terrain/simulate.mjs 09",
  );
function field(name) {
  const data = readFileSync(source + name + ".f32");
  return new Float32Array(data.buffer, data.byteOffset, n * n);
}
const elevation = field("eroded"),
  forest = field("forest"),
  soil = field("soil"),
  flow = field("flow");
const noise = variation(report.settings.seed);
function sample(field, x, z) {
  const u = mid + (x - windowX) / step,
    v = mid + (z - windowZ) / step;
  const i = Math.floor(u) + n * Math.floor(v);
  return mix(
    mix(field[i], field[i + 1], u % 1),
    mix(field[i + n], field[i + n + 1], u % 1),
    v % 1,
  );
}
// Filter to the local sampling footprint before reducing resolution.
// This suppresses aliasing along the skyline while retaining the cliff.
function height(x, z, radius) {
  let y = sample(elevation, x, z);
  if (radius > 0) {
    y *= 4;
    for (const dx of [-radius, 0, radius])
      for (const dz of [-radius, 0, radius])
        if (dx || dz)
          y += sample(elevation, x + dx, z + dz) * (dx && dz ? 1 : 2);
    y /= 16;
  }
  return WATER_Y + y - report.level;
}

function grade(x, z, y) {
  // Grade the overlapping slabs and leave room beneath the lab plunge tank.
  const rect = (cx, cz, w, d) =>
    Math.max(0, Math.abs(x - cx) - w, Math.abs(z - cz) - d);
  const distance = Math.min(
    rect(windowX, 1.62, 18.33, 11.62),
    rect(windowX, -20, 8, 10),
    rect(windowX, -90, 14, 60),
    rect(-32, -20, 30, 18),
  );
  const base = -0.54 - 1.4 * (1 - smooth(4, 10, rect(-25, -20, 5, 6)));
  const lip =
    smooth(0, 1.7, z - windowZ) * (1 - smooth(17, 50, Math.abs(x - windowX)));
  const edge = smooth(0.4, 9 - 6 * lip, distance);
  // Undercut the turf at the court so the drop reads from inside. Fade
  // back into the simulated cliff well before its intersection with water.
  const cut =
    lip *
    smooth(0, 4 + 1.4 * noise(x, z, 5), distance) *
    (1 - smooth(5, 23, distance));
  const relief =
    0.74 * noise(x, z, 11) + 0.22 * noise(x, z, 4) + 0.065 * noise(x, z, 1.45);
  return (
    mix(base, y + relief * (1 - smooth(28, 112, distance)), edge) -
    cut * (4.7 + noise(x, z, 7))
  );
}

const { positions, indices } = terrainGrid();
const geometry = new BufferGeometry();
const position = new BufferAttribute(positions, 3);
geometry.setAttribute("position", position);
geometry.setIndex(indices);
for (let i = 0; i < position.count; i++) {
  const x = position.getX(i),
    z = position.getZ(i);
  const radius =
    i >= rimStart
      ? 13
      : i >= ventStart
        ? 4
        : 7 * smooth(45, 315, Math.hypot(x - windowX, z - windowZ));
  const y = height(x, z, radius);
  const ground = i < ventStart ? grade(x, z, y) : y;
  if (!Number.isFinite(ground)) throw Error("Missing terrain sample");
  position.setY(i, Math.round(ground * 32) / 32);
}
geometry.computeVertexNormals();

// Scatter by projected surface area, interpolating the exact triangle
// under each root. Leave the centre of the gallery and the court clear.
const trees = [];
const planted = [
  [21, -12, 8.4],
  [28, -8, 11],
  [32, -14, 6.7],
  [25, -28, 10.4],
  [30, -32, 8],
  [36, -27, 7.8],
  [-20, 10, 8.7],
  [32, 12, 9.3],
];
const rng = randomStream(report.settings.seed + 39);
const origin = new Vector3(),
  ab = new Vector3(),
  ac = new Vector3();
const p = new Vector3(),
  normal = new Vector3();
const anchors = new Set();
const counts = [0, 0, 0];
for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i],
    b = indices[i + 1],
    c = indices[i + 2];
  const rim = a >= rimStart,
    vent = a >= ventStart && !rim;
  origin.fromArray(positions, 3 * a);
  ab.fromArray(positions, 3 * b).sub(origin);
  ac.fromArray(positions, 3 * c).sub(origin);
  normal.crossVectors(ab, ac);
  if (normal.y / normal.length() < 0.69) continue;
  if (a < ventStart)
    for (const [x, z, h] of planted) {
      const u = ((z - origin.z) * ac.x - (x - origin.x) * ac.z) / normal.y;
      const v = ((x - origin.x) * ab.z - (z - origin.z) * ab.x) / normal.y;
      if (u >= 0 && v >= 0 && u + v < 1)
        trees.push([x, origin.y + ab.y * u + ac.y * v - 0.17, z, -h]);
    }
  const density = rim
    ? 0.00114
    : vent
      ? 0.052
      : 0.004 + 0.03 * (1 - smooth(95, 230, Math.hypot(origin.x, origin.z)));
  const count = Math.floor(rng() + 0.5 * normal.y * density);
  for (let j = 0; j < count; j++) {
    const u = Math.sqrt(rng()),
      v = rng() * u;
    p.copy(origin)
      .addScaledVector(ab, u - v)
      .addScaledVector(ac, v);
    const { x, y, z } = p;
    if (y < WATER_Y + 2.4 || sample(elevation, x, z) < report.level + 1.5)
      continue;
    if (x > -70 && x < 42 && z > -158 && z < 18) continue;
    const cover = sample(forest, x, z);
    if (rng() >= cover * cover) continue;
    const tree =
      (7 + 12 * rng()) * (0.67 + 0.37 * cover) * (1 - 0.4 * smooth(54, 123, y));
    trees.push([x, y - 0.23, z, tree]);
    counts[rim ? 2 : vent ? 1 : 0]++;
    if (rim) {
      anchors.add(a);
      anchors.add(b);
      anchors.add(c);
    }
  }
}
console.log(
  "trees by region",
  counts,
  "foreground",
  trees.length - counts.reduce((a, b) => a + b),
);

// Six bytes per vertex. The high bit of the last byte locks vertices
// supporting tree roots when the distant rim is simplified.
const data = Buffer.alloc(
  position.count * 6 + 2 * depthSize ** 2 + trees.length * 8,
);
const basalt = new Color("#575458"),
  tuff = new Color("#ac9880"),
  fir = new Color("#173b36"),
  grass = new Color("#ab995d"),
  fern = new Color("#566e40");
const color = new Color(),
  rock = new Color();
for (let i = 0; i < position.count; i++) {
  const x = position.getX(i),
    z = position.getZ(i),
    y = position.getY(i);
  const up = geometry.attributes.normal.getY(i);
  const crag = noise(x, z, 42),
    drift = noise(x + 65, z, 86);
  const cover = sample(forest, x, z);
  const wet = clamp(Math.log1p(sample(flow, x, z) / 36) * 0.27);
  const talus = smooth(0, 9, sample(soil, x, z));
  const fringe =
    smooth(-1.8, 0.3, z - windowZ) *
    (1 - smooth(17, 49, Math.abs(x - windowX)));
  const exposed = Math.max(
    1 - smooth(0.6, 0.91, up),
    fringe * clamp(0.82 + 0.37 * noise(x, z, 2.7)),
  );
  rock
    .copy(basalt)
    .lerp(tuff, clamp(0.32 + 0.26 * crag + 0.28 * talus + 0.12 * drift));
  color
    .copy(grass)
    .lerp(fern, clamp(0.51 + 0.32 * noise(x, z, 19) + 0.21 * wet));
  color.lerp(fir, clamp(cover * 1.18));
  color.lerp(
    rock,
    Math.max(
      exposed,
      smooth(104, 165, y + 18 * drift),
      1 - smooth(WATER_Y + 1, WATER_Y + 8, y),
    ),
  );
  // Sheltered faces receive less skylight. Estimate horizon obstruction
  // from the unsimplified elevation field in eight compass directions.
  let shade = 0;
  for (let j = 0; j < 8; j++) {
    let horizon = 0;
    for (const r of [12, 36, 90, 180]) {
      const yy = height(
        x + r * Math.sin((j * Math.PI) / 4),
        z + r * Math.cos((j * Math.PI) / 4),
        0,
      );
      if (Number.isFinite(yy)) horizon = Math.max(horizon, clamp((yy - y) / r));
    }
    shade += horizon / 8;
  }
  color.multiplyScalar(
    (1 - 0.91 * shade) *
      (1 + 0.21 * noise(x, z, 7) + 0.19 * drift + 0.13 * noise(x, z, 2.7)),
  );
  for (const [tx, tz, h] of planted)
    color.multiplyScalar(
      0.25 + 0.75 * smooth(0, h * 0.51, Math.hypot(x - tx, z - tz)),
    );
  if (i >= rimStart) color.multiplyScalar(1.3);
  const snow = (y + 27 * drift + 16 * crag - 118) / 106 - (1 - up) * 1.73;
  if (!Number.isFinite(color.r + color.g + color.b) || !color.getHex())
    throw Error("Invalid ground color " + i);
  data.writeInt16LE(Math.round(y * 32), 6 * i);
  data.writeUIntBE(color.getHex(), 6 * i + 2, 3);
  data[6 * i + 5] =
    Math.round(clamp(0.5 + snow * 0.5) * 127) + (anchors.has(i) ? 128 : 0);
}
// The lake material uses the same bathymetry as the shoreline.
let offset = position.count * 6;
for (let j = 0; j < depthSize; j++)
  for (let i = 0; i < depthSize; i++) {
    const x = windowX + lakeWidth * ((i + 0.5) / depthSize - 0.5);
    const z = basinZ + lakeWidth * ((j + 0.5) / depthSize - 0.5);
    const depth = WATER_Y - height(x, z, 4);
    data[offset++] = Math.round(255 * clamp(depth / 105));
    // Trace the reflected court sightline to the opposite bank. Keep a
    // soft visibility value so small ripples can distort it in one sample.
    const length = Math.max(1, Math.hypot(x - windowX, z - windowZ));
    let land = 0;
    if (depth > 0)
      for (let d = 8; d < 1660; d += 6 + d * 0.035) {
        const tx = x + (d * (x - windowX)) / length,
          tz = z + (d * (z - windowZ)) / length;
        if (Math.abs(tx - windowX) > 2260 || Math.abs(tz - windowZ) > 2260)
          break;
        const rise =
          height(tx, tz, 0) - WATER_Y - ((1.83 - WATER_Y) * d) / length;
        land = Math.max(land, smooth(-6, 18, rise) * Math.exp(-d / 940));
        if (rise > 18) break;
      }
    data[offset++] = Math.round(255 * land);
  }
for (const tree of trees)
  for (const t of tree) {
    data.writeInt16LE(Math.round(t * 12), offset);
    offset += 2;
  }
writeFileSync("src/world/environment/terrain/broken-crescent.bin", data);
console.log(
  position.count,
  "vertices,",
  indices.length / 3,
  "triangles,",
  data.length,
  "bytes",
);
