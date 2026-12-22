import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
} from "three";

// Raven.blend uses three adjoining strips for the grip and one for
// each other finish. Red carries relief and contact shading, green
// roughness and blue metalness.
// Each row defines roughness, metalness, grain and brush intensity.
const rubber = [0.74, 0.01, 0.66, 0] as const;
const finishes = [
  [0.227, 0.965, 0.023, 0.006], // chrome
  [0.33, 0.93, 0.032, 0.012], // satin silver and brass
  [0.373, 0.78, 0.088, 0.06], // gunmetal
  [0.48, 0.6, 0.056, 0], // blackened steel
  rubber,
  rubber,
  rubber,
  [0.655, 0.01, 0.39, 0], // heel
] as const;

export function ravenFinish() {
  const width = 512,
    rows = 128;
  const height = rows * finishes.length;
  const pixels = new Uint8ClampedArray(width * height * 4);
  let seed = 9;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  }
  // Blend two sizes of rounded grain into the moulded rubber. Wrap U
  // around the backstrap so the relief meets across the seam.
  function grainField(size: number) {
    const columns = width / size;
    const field = Float32Array.from(
      { length: columns * ((4 * rows) / size + 1) },
      noise,
    );
    return (x: number, y: number) => {
      const u = x / size;
      const v = (y - 4 * rows) / size;
      const a = Math.floor(u);
      const b = (a + 1) % columns;
      const row = Math.floor(v) * columns;
      const blend = (offset: number) =>
        field[offset + a] * (1 - (u - a)) + field[offset + b] * (u - a);
      return blend(row) * (1 - (v % 1)) + blend(row + columns) * (v % 1);
    };
  }
  const stipple = grainField(2);
  const pebble = grainField(8);
  for (let y = 0; y < height; y++) {
    const strip = Math.floor(y / rows);
    const [rough, metal, grain, brush] = finishes[strip];
    const streak = brush * noise();
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const fleck = grain * noise();
      const relief =
        strip >= 4 ? grain * (stipple(x, y) + 0.4 * pebble(x, y)) : 0;
      pixels[i] =
        (strip >= 4 ? 210 : 230) + 105 * fleck + 52 * streak + 122 * relief;
      pixels[i + 1] = 255 * (rough + 0.24 * fleck + streak - 0.19 * relief);
      pixels[i + 2] = 255 * metal;
      pixels[i + 3] = 255;
    }
  }
  const map = new DataTexture(new Uint8Array(pixels.buffer), width, height);
  map.anisotropy = 4;
  map.wrapS = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
