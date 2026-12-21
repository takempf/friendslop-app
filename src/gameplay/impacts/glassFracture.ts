import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Vector2,
} from "three";
import { grainField } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";

const size = 512;
const center = size / 2;
const bore = 36;
export const boreRatio = bore / size;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Bake in texel space. Each split has a polished face and a scattering lip
// with opposing tangent normals. Weight all three channels by coverage so
// the mip chain retains fine bright edges against transparent neighbours.
function fracture() {
  const random = randomStream(58213);
  const data = new Uint8ClampedArray(size * size * 4);
  function facet(
    i: number,
    nx: number,
    ny: number,
    frost: number,
    alpha: number,
  ) {
    const a = 255 * clamp(alpha);
    const j = 4 * i;
    if (a <= data[j + 3]) return;
    data[j] = (0.5 + 0.5 * nx) * a;
    data[j + 1] = (0.5 + 0.5 * ny) * a;
    data[j + 2] = clamp(frost) * a;
    data[j + 3] = a;
  }
  const grain = grainField(
    size,
    [
      [14, 0.54],
      [41, 0.42],
      [110, 0.21],
      [245, 0.18],
    ],
    random,
  );
  // The sloping inner cut catches the room reflected across the opening.
  // Crushed glass becomes progressively clearer away from that cut.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - center,
        dy = y + 0.5 - center;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r < 30 || r > 184) continue;
      const i = x + y * size;
      const g = grain[i],
        grit = random() - 0.5;
      const edge = r - bore + 6 * g + 1.6 * grit;
      if (edge <= 0) continue;
      const rim = clamp((8 + 14 * g - edge + 4 * grit) / 4);
      const powder = clamp((98 - r + g * 83) / 34);
      const veil = clamp((160 - r + g * 47) / 31);
      const tilt = rim * (0.8 + 0.26 * g);
      facet(
        i,
        (-tilt * dx) / r + 0.32 * grit,
        (-tilt * dy) / r + 0.32 * (random() - 0.5),
        0.85 - rim * 0.8 + 0.25 * grit,
        clamp(edge) * (0.11 * veil + 0.62 * powder) * (0.92 + g + 0.78 * grit),
      );
    }
  }

  function split(
    a: Vector2,
    b: Vector2,
    width: number,
    strength: number,
    frost: number,
  ) {
    const axis = b.clone().sub(a);
    const length = axis.length();
    axis.normalize();
    const pad = Math.ceil(width) + 1;
    const left = Math.max(0, Math.floor(Math.min(a.x, b.x)) - pad);
    const right = Math.min(size - 1, Math.ceil(Math.max(a.x, b.x)) + pad);
    const bottom = Math.max(0, Math.floor(Math.min(a.y, b.y)) - pad);
    const top = Math.min(size - 1, Math.ceil(Math.max(a.y, b.y)) + pad);
    const face = random() < 0.5 ? 1 : -1;
    for (let y = bottom; y <= top; y++) {
      for (let x = left; x <= right; x++) {
        const dx = x + 0.5 - a.x,
          dy = y + 0.5 - a.y;
        const t = (dx * axis.x + dy * axis.y) / length;
        if (t < 0 || t > 1) continue;
        const i = y * size + x;
        const d = dy * axis.x - dx * axis.y + 2 * grain[i];
        const coverage = clamp(
          width * (1 - 0.85 * t + grain[i]) + 0.5 - Math.abs(d),
        );
        if (!coverage) continue;
        const slope = Math.sign(d) * (0.53 + random() * 0.34);
        facet(
          i,
          -axis.y * slope,
          axis.x * slope,
          face * d > 0 ? 1 : frost,
          coverage * strength * (0.68 + 0.55 * random()),
        );
      }
    }
  }

  const point = (angle: number, r: number) =>
    new Vector2(center + r * Math.cos(angle), center + r * Math.sin(angle));
  // Radial cracks run furthest. Partial cross fractures stop at the next
  // spoke, leaving irregular, clear polygons between the broken edges.
  const spokes = Array.from({ length: 15 }, (_, i) => {
    const a = ((i + 0.68 * random()) * Math.PI * 2) / 15;
    return [
      46,
      73 + 20 * random(),
      107 + 27 * random(),
      143 + 26 * random(),
      182 + 64 * random(),
    ].map((r) => point(a + 0.078 * (random() - 0.5), r));
  });
  for (const [i, spoke] of spokes.entries()) {
    const next = spokes[(i + 1) % spokes.length];
    for (let j = 1; j < spoke.length; j++) {
      const outer = j === spoke.length - 1;
      if (!outer && random() < 0.88) {
        split(spoke[j], next[j], 1.1 + random(), 0.45 + random() * 0.45, 0.36);
        split(spoke[j], next[j], 3 + random() * 7, 0.23, random());
      }
      if (outer && random() < 0.18) continue;
      const start = spoke[j - 1],
        end = spoke[j];
      split(start, end, outer ? 1.85 : 2.7, 0.96, outer ? 0.04 : 0.42);
      if (!outer) split(start, end, 3 + random() * 6, 0.43, 0.86);
      if (random() < 0.54) {
        const fork = start.clone().lerp(end, random() * 0.58);
        const arm = end
          .clone()
          .sub(fork)
          .multiplyScalar(0.44 + 0.4 * random());
        arm.rotateAround(new Vector2(), (random() - 0.5) * 1.8);
        split(fork, arm.add(fork), 1.2, 0.66, 0.3);
      }
    }
  }
  // Smaller slivers and chips break up the frost without filling the bore.
  for (let i = 0; i < 2400; i++) {
    const a = random() * 2 * Math.PI;
    const r = 41 + 113 * random() ** 1.7;
    const length = i < 42 ? 15 + random() * 31 : 1 + 7 * random() ** 3;
    split(
      point(a, r),
      point(a + (random() - 0.5) * 0.09, r + length),
      0.7 + 3.3 * random(),
      (0.31 + 0.77 * random()) * clamp((167 - r) / 82),
      0.38 + 0.62 * random(),
    );
  }
  return new Uint8Array(data.buffer);
}

let pixels: Uint8Array | undefined;

export function glassFractureMap() {
  const map = new DataTexture((pixels ??= fracture()), size, size);
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
