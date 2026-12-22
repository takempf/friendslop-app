import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import {
  n,
  step,
  count,
  cell,
  mid,
  smooth,
  mix,
  clamp,
  randomStream,
} from "./grid.mjs";
export const { createCanvas, ImageData } = createRequire(import.meta.url)(
  "../../node_modules/.benchmark/node_modules/@napi-rs/canvas",
);

export function load(id) {
  const dir = "media/caldera/runs/" + id + "/";
  const data = JSON.parse(readFileSync(dir + "result.json"));
  const read = (name) => {
    const bytes = readFileSync(dir + name + ".f32");
    return new Float32Array(bytes.buffer, bytes.byteOffset, count);
  };
  return {
    ...data,
    read,
    h: read("eroded"),
    water: readFileSync(dir + "lake.u8"),
    trees: read("forest"),
    soil: read("soil"),
  };
}

const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const scale = (a, t) => a.map((v) => clamp((v * t) / 255) * 255);
const lightRock = [201, 185, 150],
  basalt = [116, 113, 102],
  grasses = [154, 161, 99],
  fir = [28, 75, 60];
const deep = [15, 50, 91],
  bay = [21, 104, 139],
  shore = [97, 183, 178];

// Hillshade from the actual gradient, short horizons and modelled cover.
// Use the same light and elevation ramp at every stage and across runs.
function shade(run, stage) {
  const { water, level, trees, soil } = run;
  const h = ["lake", "forest"].includes(stage) ? run.h : run.read(stage);
  const data = new Uint8ClampedArray(4 * count);
  const random = randomStream(34267);
  for (let i = 0; i < count; i++) {
    const x = i % n,
      z = Math.floor(i / n);
    const y = h[i] - level;
    const dx = (h[i + 1] - h[i - 1]) / (2 * step) || 0,
      dz = (h[i + n] - h[i - n]) / (2 * step) || 0;
    const slope = Math.hypot(dx, dz);
    const up = 1 / Math.hypot(1, slope);
    const relief = (dx * 0.66 + dz * 0.53 + 0.51) * up;
    const submerged = water[i] && (stage === "lake" || stage === "forest");
    let rgb;
    if (submerged) {
      const shallows = blend(shore, bay, smooth(0, 29, -y));
      rgb = blend(shallows, deep, smooth(18, 116, -y));
      rgb = scale(rgb, 1 + 0.07 * (relief - 0.51) + 0.02 * (random() - 0.5));
    } else {
      const cover = stage === "forest" ? trees[i] : 0;
      const soiliness =
        stage === "forest" || stage === "eroded" || stage === "lake"
          ? smooth(0, 8, soil[i])
          : 0;
      const rock = blend(
        basalt,
        lightRock,
        clamp(0.48 + y / 580 + 0.17 * soiliness),
      );
      const green = blend(
        grasses,
        fir,
        clamp(cover * 1.35 + random() * 0.26 - 0.1),
      );
      const exposed = smooth(0.4, 0.86, slope);
      const surface =
        stage === "forest"
          ? blend(
              rock,
              green,
              (1 - exposed) * smooth(1, 13, y) * (1 - smooth(182, 241, y)),
            )
          : rock;
      const snow = smooth(200, 264, y) * (1 - exposed);
      let shade = 0.59 + relief * 0.64;
      for (const k of [2, 5, 11, 25, 52]) {
        if (x < k || z < k) continue;
        const blocker = (h[i - k * n - k] - h[i]) / (k * step * Math.SQRT2);
        shade *= 1 - 0.12 * smooth(0.35, 1.18, blocker);
      }
      const texture = 1 + (random() - 0.5) * (0.06 + 0.4 * cover);
      rgb = scale(
        blend(surface, [231, 233, 225], snow),
        Math.max(0.28, shade) * texture,
      );
      if (
        stage !== "forest" &&
        Math.floor(y / 40) !== Math.floor((h[i - n] - level) / 40)
      )
        rgb = scale(rgb, 0.85);
    }
    data[4 * i] = rgb[0];
    data[4 * i + 1] = rgb[1];
    data[4 * i + 2] = rgb[2];
    data[4 * i + 3] = 255;
  }
  const map = createCanvas(n, n);
  map.getContext("2d").putImageData(new ImageData(data, n, n), 0, 0);
  return map;
}

export function plan(run, stage, zoom = false) {
  const width = zoom ? 1040 : 1080;
  const out = createCanvas(width, width),
    ctx = out.getContext("2d");
  const span = zoom ? 1680 : 4360;
  const ppm = width / span;
  const centreZ = zoom ? -113 : -84;
  const project = ([x, z]) => [
    width / 2 + x * ppm,
    width / 2 + (z - centreZ) * ppm,
  ];
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    shade(run, stage),
    mid + 0.5 - span / (2 * step),
    mid + 0.5 + (centreZ - span / 2) / step,
    span / step,
    span / step,
    0,
    0,
    width,
    width,
  );
  if (stage === "forest") {
    const [x, y] = project([0, 0]);
    ctx.lineCap = "round";
    if (zoom) {
      // Approximate facility footprint projected relative to the court glazing.
      ctx.fillStyle = "#f7e4b8";
      ctx.strokeStyle = "#25352c";
      ctx.lineWidth = 1;
      for (const [a, b, w, d] of [
        [-18, -23, 36, 23],
        [-8, -43, 16, 20],
        [-14, -163, 28, 120],
        [-68, -51, 60, 36],
      ]) {
        ctx.fillRect(x + a * ppm, y + b * ppm, w * ppm, d * ppm);
        ctx.strokeRect(x + a * ppm, y + b * ppm, w * ppm, d * ppm);
      }
      ctx.beginPath();
      ctx.moveTo(...project(run.crossing[0]));
      ctx.lineTo(...project(run.crossing[1]));
      ctx.strokeStyle = "#fff1b3";
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.arc(x, y, zoom ? 7 : 5, 0, 2 * Math.PI);
    ctx.fillStyle = "#ff7549";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "white";
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(9,26,33,.74)";
  ctx.fillRect(20, width - 70, 224, 48);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 18px sans-serif";
  const metres = zoom ? 150 : 500;
  ctx.fillRect(34, width - 48, metres * ppm, 4);
  ctx.fillText(metres + " m", 47 + metres * ppm, width - 40);
  ctx.fillStyle = "rgba(9,26,33,.74)";
  ctx.fillRect(width - 70, 19, 48, 69);
  ctx.fillStyle = "white";
  ctx.fillText("N", width - 53, 79);
  ctx.beginPath();
  ctx.moveTo(width - 46, 26);
  ctx.lineTo(width - 36, 57);
  ctx.lineTo(width - 46, 51);
  ctx.lineTo(width - 56, 57);
  ctx.fill();
  return out;
}

// A cylindrical line-of-sight diagram. Each column marches through the
// heightfield, keeping only nearer relief above the previous horizon.
export function sightline(run) {
  const width = 1680,
    height = 430;
  const out = createCanvas(width, height),
    ctx = out.getContext("2d");
  const horizon = 132,
    focal = width / ((110 * Math.PI) / 180);
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#80aecb");
  sky.addColorStop(1, "#e7ede8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  const { h, level, trees } = run;
  const eye = h[cell(0, 0)] + 1.83;
  const random = randomStream(671);
  function sample(map, x, z) {
    const j = Math.floor(x) + n * Math.floor(z);
    return mix(
      mix(map[j], map[j + 1], x % 1),
      mix(map[j + n], map[j + n + 1], x % 1),
      z % 1,
    );
  }
  for (let col = 0; col < width; col++) {
    const theta = (width / 2 - col) / focal;
    const u = Math.sin(theta),
      v = Math.cos(theta);
    let roof = height;
    for (let r = step; r < 2210; r += 1 + r / 950) {
      const x = mid + (u * r) / step,
        z = mid + (v * r) / step;
      const ground = sample(h, x, z);
      const water = ground < level && sample(run.water, x, z) > 0;
      const cover = sample(trees, x, z);
      const y = water
        ? level
        : ground +
          cover *
            (6 +
              1.25 * Math.sin(8 * x + z * 3) +
              0.85 * Math.sin(13 * z - x * 2));
      const top = Math.max(
        0,
        Math.round(horizon - focal * Math.atan2(y - eye, r)),
      );
      if (top >= roof) continue;
      let color;
      if (water) {
        const reflected = clamp((r - 80) / 840);
        color = blend([16, 73, 109], [100, 151, 179], reflected);
        color = blend(
          color,
          [54, 143, 158],
          0.58 * smooth(24, 0, level - ground),
        );
      } else {
        const dx = (sample(h, x + 1, z) - sample(h, x - 1, z)) / (2 * step);
        const dz = (sample(h, x, z + 1) - sample(h, x, z - 1)) / (2 * step);
        const sun = (0.66 * dx + 0.43 * dz + 0.52) / Math.hypot(1, dx, dz);
        const leaves = blend([103, 124, 76], [20, 58, 43], clamp(1.5 * cover));
        const exposed = smooth(0.26, 0.8, Math.hypot(dx, dz));
        const material = blend(
          leaves,
          basalt,
          Math.max(exposed, smooth(140, 224, y)),
        );
        const shaded = scale(
          material,
          0.73 + 0.58 * sun + 0.13 * (random() - 0.5),
        );
        color = blend(shaded, [153, 183, 203], 1 - Math.exp(-0.00041 * r));
      }
      for (let row = top; row < roof; row++) {
        const offset = 4 * (col + row * width);
        const tone = water
          ? 1 +
            0.045 * Math.sin(row * 1.85 + col * 0.013) +
            0.06 * (random() - 0.5)
          : 1;
        for (let c = 0; c < 3; c++) pixels.data[offset + c] = color[c] * tone;
      }
      roof = top;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return out;
}
