import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from "three";
import { randomStream } from "@/world/summit/architecture/geometry";

// Shape parameters are fractions of trunk height. Use the same growth
// pattern for folded boughs near the windows and the distant silhouettes.
const forms = [
  // tallest leader, tight lower skirt
  { base: 0.11, width: 0.161, tiers: 22, droop: 0.41, lean: 0.014 },
  { base: 0.29, width: 0.193, tiers: 17, droop: 0.17, lean: -0.048 },
  { base: 0.13, width: 0.19, tiers: 21, droop: 0.59, lean: 0.021 },
  { base: 0.19, width: 0.134, tiers: 24, droop: 0.27, lean: -0.012 },
];
export const varieties = forms.length;
export function trunkX(species: number, h: number) {
  return forms[species].lean * (h * h + 0.09 * Math.sin(h * 7));
}

export function whorls(
  species: number,
  emit: (
    y: number,
    angle: number,
    length: number,
    slope: number,
    shade: number,
  ) => void,
) {
  const { base, width, tiers, droop } = forms[species];
  const rand = randomStream(977 + 37 * species);
  let heading = rand() * 6.28;
  for (let layer = 0; layer < tiers; layer++) {
    const t = 1 - (1 - layer / tiers) ** 1.25;
    const span =
      width *
      (1 - t) ** 0.69 *
      (0.69 + 0.31 * Math.min(1, t * 6)) *
      (0.83 + 0.32 * rand());
    const count = 4 + Math.floor(rand() * 3);
    heading += 2.4 + rand();
    for (let i = 0; i < count; i++) {
      // Leave occasional broken sectors so daylight gets into the crown.
      if (rand() < 0.12 * (1 - t)) continue;
      const a = heading + (2 * Math.PI * (i + rand() * 0.49)) / count;
      const y = base + (1 - base) * t + (0.072 - 0.052 * t) * rand();
      const slope =
        -0.11 - droop * (1 - t) ** 2 + 0.64 * t ** 4 + 0.68 * (rand() - 0.5);
      emit(
        y,
        a,
        span * (0.62 + 0.54 * rand()),
        slope,
        (0.7 + 0.36 * t) * (0.72 + 0.48 * rand()),
      );
    }
  }
}

// Bake two small foliage atlases once. Thin side shoots branch again into
// needle clusters, with shaded inner wood and sunlit new growth at the tips.
export function pineAtlas(distant: boolean) {
  const rand = randomStream(distant ? 540 : 804);
  const w = distant ? 1024 : 512,
    h = 512;
  const pixels = new Uint8Array(w * h * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 39;
    pixels[i + 1] = 65;
    pixels[i + 2] = 48;
  }
  function sprig(
    x: number,
    y: number,
    dx: number,
    dy: number,
    r: number,
    tone: number,
    wood = false,
  ) {
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))) || 1;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = Math.round(x + t * dx),
        v = Math.round(y + t * dy),
        b = Math.floor(r * (1 - (wood ? 0.18 : 0.68) * t));
      const light = tone * (0.72 + 0.43 * t);
      for (let sy = v - b; sy <= v + b; sy++)
        for (let sx = u - b; sx <= u + b; sx++) {
          if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
          const k = 4 * (sx + sy * w);
          pixels[k] = Math.min(
            255,
            wood ? 115 * light : 39 * light + 33 * light * light,
          );
          pixels[k + 1] = Math.min(255, (wood ? 84 : 117) * light);
          pixels[k + 2] = Math.min(255, (wood ? 60 : 84) * light);
          pixels[k + 3] = 255;
        }
    }
  }
  for (let style = 0; style < varieties; style++) {
    if (distant) {
      const stem = (style + 0.5) * 256;
      let prev = stem;
      for (let i = 1; i <= 8; i++) {
        const x = stem + trunkX(style, i / 8) * 498;
        sprig(prev, (i - 1) * 62, x - prev, 63, 5.5 - i * 0.46, 0.72, true);
        prev = x;
      }
      whorls(style, (y, a, span, slope, shade) => {
        const x = stem + trunkX(style, y) * 498;
        const l = span * 489,
          dx = l * Math.cos(a);
        const dy = l * slope;
        sprig(x, y * 496, dx, dy, 1, shade * 0.67, true);
        for (let i = 0; i < 32; i++) {
          const t = 0.1 + 0.88 * rand(),
            s = l * (0.18 + 0.31 * rand()) * (1 - t * 0.7);
          const u = x + dx * t,
            v = y * 496 + dy * t - 0.095 * l * Math.sin(t * Math.PI);
          const side = (rand() - 0.5) * 1.9 * s;
          const fall = s * (0.32 - 1.29 * rand()) + dy * 0.13;
          const light = shade * (0.44 + 0.51 * rand() + 0.51 * t);
          sprig(u, v, dx * 0.22 + side, fall, 2, light * 0.77);
          for (let j = 0; j < 7; j++) {
            const f = rand();
            sprig(
              u + (dx * 0.22 + side) * f,
              v + fall * f,
              side * 0.27 + dx * 0.06 + 7 * rand() - 3,
              (rand() - 0.51) * s * 0.89 + 2,
              1.7,
              light * (0.76 + 0.5 * f),
            );
          }
        }
      });
    } else {
      const x = 256 * (style % 2),
        y = 128 + 256 * Math.floor(style / 2);
      sprig(x + 2, y, 248, 0, 3, 0.74, true);
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < 17; i++) {
          // A short bare heel, then sprays alternating on either side.
          const t = (i + rand()) / 18,
            u = x + 7 + 221 * t;
          const dy = side * (0.31 + 0.66 * rand()) * 97 * (1 - t ** 1.7);
          const dx = (0.27 + 0.62 * rand()) * Math.min(96, 234 - u + x);
          const shade = 0.49 + 0.39 * rand() + 0.27 * t;
          sprig(u, y, dx, dy, 1, shade, true);
          for (let j = 0; j < 19; j++) {
            const f = rand(),
              b = u + f * dx,
              c = y + f * dy;
            const du = Math.min(x + 243 - b, 6 + rand() * 15);
            const dv = (j % 2 === 0 ? 1 : -1) * (0.3 + rand()) * 11 + dy * 0.14;
            const tone = shade * (0.63 + 0.5 * f + 0.22 * rand());
            sprig(b, c, du, dv, 1.4, tone);
            for (let k = 0; k < 12; k++) {
              const q = rand();
              sprig(
                b + du * q,
                c + dv * q,
                2 + 5 * rand(),
                (rand() - 0.5) * 9 + dv * 0.31,
                0,
                tone * (0.87 + rand() * 0.42),
              );
            }
          }
        }
      }
    }
  }
  const map = new DataTexture(pixels, w, h);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
