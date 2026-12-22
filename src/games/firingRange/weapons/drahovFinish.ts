import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  RepeatWrapping,
} from "three";

const width = 512;
const rows = 128;
// The Blender image uses the same eight strips. U runs with the grain,
// wrapping along long panels and around turned collars.
// Roughness, metalness, grain, directional brush, depth of fine scores.
const finishes = [
  [0.56, 0.02, 0.43, 0, 0.32], // moulded composite
  [0.78, 0.01, 0.95, 0, 0], // rubber
  [0.4, 0.78, 0.18, 0.56, 0.75], // blued steel
  [0.43, 0.89, 0.23, 0.72, 1], // brushed casing
  [0.25, 0.84, 0.07, 0.23, 0.72], // satin silver bolt and handle
  [0.46, 0.63, 0.38, 0.14, 0.46], // bead-blasted gunmetal
  [0.43, 0.02, 0.06, 0, 0], // enamel
  [0.31, 0.89, 0.12, 0.68, 0.51], // cartridge
] as const;
const height = rows * finishes.length;

export function drahovFinish() {
  const pixels = new Uint8ClampedArray(width * height * 4);
  let seed = 36;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };

  // Interpolate with zero slope at the lattice points. A hard change of
  // slope shows up as a grid in the reflection of a long ceiling light.
  function field(dx: number, dy: number) {
    const columns = width / dx;
    const grid = Float32Array.from(
      { length: columns * (height / dy + 1) },
      noise,
    );
    const blend = Float32Array.from({ length: dx }, (_, i) =>
      MathUtils.smoothstep(i, 0, dx),
    );
    const row = new Float32Array(width);
    return (y: number) => {
      const base = Math.floor(y / dy) * columns;
      const t = MathUtils.smoothstep(y % dy, 0, dy);
      const sample = (x: number) =>
        MathUtils.lerp(grid[base + x], grid[base + columns + x], t);
      // Interpolate the shared endpoints only once per span. Wrap at U = 1.
      let left = sample(0);
      for (let col = 0; col < columns; col++) {
        const right = sample((col + 1) % columns);
        for (let x = 0; x < dx; x++) {
          row[col * dx + x] = MathUtils.lerp(left, right, blend[x]);
        }
        left = right;
      }
      return row;
    };
  }

  const waviness = field(32, 16);
  const polish = field(16, 8);
  const tooth = field(4, 4);
  const brush = field(64, 1);
  for (let y = 0; y < height; y++) {
    const [rough, metal, grain, direction] = finishes[Math.floor(y / rows)];
    const roll = waviness(y),
      wear = polish(y);
    const fine = tooth(y),
      lines = brush(y);
    for (let x = 0; x < width; x++) {
      const cut = direction * lines[x] * (0.8 - wear[x]);
      const pores = grain * (fine[x] + 0.9 * noise());
      const i = 4 * (y * width + x);
      // Red doubles as occlusion. The high surface sits near white with
      // room for a raised lip, while pores and cuts shade their own beds.
      pixels[i] = 230 + 36 * roll[x] + 16 * fine[x] + 48 * pores + 22 * cut;
      pixels[i + 1] =
        255 *
        (rough +
          0.095 * wear[x] +
          0.04 * roll[x] +
          0.05 * fine[x] +
          0.13 * cut -
          0.17 * pores);
      pixels[i + 2] = 255 * metal;
      pixels[i + 3] = 255;
    }
  }

  // Short groups of hairlines left by the same pass. Fade the ends, let
  // the tool skip, and catch light on the raised side of each score.
  for (const [strip, finish] of finishes.entries()) {
    const depth = finish[4];
    if (!depth) continue;
    for (let pass = 0; pass < 54; pass++) {
      const along = Math.floor(width * (noise() + 0.5));
      const across = rows * (strip + 0.5) + (rows - 28) * noise();
      const slope = noise() * (pass % 4 ? 0.075 : 0.64);
      const length = Math.round((pass % 4 ? 66 : 25) * (0.65 + noise()));
      for (let stroke = 0; stroke < 3; stroke++) {
        const start = along + Math.round(14 * noise());
        const y = across + 5 * noise();
        const strength = (depth * (0.85 + noise())) / (1 + stroke);
        for (let k = 0; k < length; k++) {
          const t = k / length;
          const mark = strength * 4 * t * (1 - t) * (0.85 + 0.65 * noise());
          const v = y + slope * (k - length / 2);
          const x = (start + k + width) % width;
          const i = (Math.floor(v) * width + x) * 4;
          const fraction = v % 1;
          for (let side = 0; side < 2; side++) {
            const offset = i + side * width * 4;
            const amount = mark * (side ? fraction : 1 - fraction);
            pixels[offset] -= 115 * amount;
            pixels[offset + 1] += 48 * amount;
            pixels[offset + width * 4] += 34 * amount;
          }
        }
      }
    }
  }

  // Two shallow lines on the casing bevel. The outer pass is fainter.
  for (let x = 0; x < width; x++) {
    const edge = 4 * ((3 * rows + 19) * width + x);
    const pressure = 0.7 + 0.22 * noise();
    pixels[edge] = 255;
    pixels[edge + 1] = 68;
    pixels[edge + width * 4] = 88 + 50 * pressure;
    pixels[edge + width * 4 + 1] = 144;
    pixels[edge + width * 12] -= 52 * pressure;
  }

  const map = new DataTexture(new Uint8Array(pixels.buffer), width, height);
  map.wrapS = RepeatWrapping;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
