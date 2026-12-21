import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
} from "three";
import { randomStream } from "@/world/summit/architecture/geometry";

const size = 512;

// One tile for all six sheets and their fragments. Bend the growth rings
// around two pin knots, then add finer longitudinal fibres and open pores.
function grain() {
  const random = randomStream(10783);
  const pixels = new Uint8Array(size * size * 4);
  const fibres = Float32Array.from({ length: size }, () => random() - 0.5);
  const turn = 2 * Math.PI;
  for (let row = 0; row < size; row++) {
    const y = row / size;
    const wave = Math.sin(turn * y);
    const drift = 0.007 * wave + 0.003 * Math.sin(turn * (3 * y + 0.2));
    for (let col = 0; col < size; col++) {
      const x = col / size;
      const dx = x < 0.5 ? x - 0.22 : x - 0.76;
      const dy = y - (x < 0.5 ? 0.31 : 0.68);
      const distance = dx * dx + 0.25 * dy * dy;
      const bend = dx * Math.exp(-distance * 175);
      const knot = Math.exp(-distance * 4500);
      const u = x + drift - 0.85 * bend;
      const rings =
        19 * u +
        1.2 * Math.sin(turn * (3 * x + 0.19 * wave)) +
        0.4 * Math.sin(turn * (7 * x - y));
      const late = (0.5 + 0.5 * Math.cos(turn * rings)) ** 7;
      const strand = fibres[Math.floor(size * u) & (size - 1)];
      const value =
        209 +
        15 * Math.sin(turn * rings) -
        46 * late +
        17 * Math.sin(turn * (4 * u + 0.05 * wave)) +
        strand * 43 +
        (random() - 0.5) * 23 -
        106 * knot;
      const i = (row * size + col) * 4;
      pixels[i] =
        pixels[i + 1] =
        pixels[i + 2] =
          Math.max(0, Math.min(255, value));
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

let data: Uint8Array | undefined;
export function veneerTexture() {
  const map = new DataTexture((data ??= grain()), size, size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
