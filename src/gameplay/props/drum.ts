import {
  BoxGeometry,
  CylinderGeometry,
  DataTexture,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
} from "three";
import { randomStream } from "@/world/summit/architecture/geometry";

// The ribs are pressed out of the skin. Roll both ends back in over
// recessed heads, keeping the chimes inside the 610 x 910 mm collider.
const rib = 0.18;
const sideV = (y: number) => 0.25 + y * 0.525;
const headScale = 0.78;
type Add = (
  g: BufferGeometry,
  color: number,
  x?: number,
  y?: number,
  z?: number,
) => void;
export function drumGeometry(add: Add, distant: boolean) {
  // Keep the same roll diameter, lid depth and texture coordinates at
  // distance. Only the subpixel bevels and plug threads drop out.
  const segments = distant ? 28 : 56;
  const half = [
    [0.29, rib - 0.029],
    [0.291, rib - 0.02],
    [0.302, rib - 0.009],
    [0.305, rib - 0.004],
    [0.305, rib + 0.004],
    [0.302, rib + 0.009],
    [0.291, rib + 0.02],
    [0.29, rib + 0.029],
    [0.29, 0.431],
    [0.292, 0.437],
    [0.299, 0.439],
    [0.302, 0.444],
    [0.302, 0.45],
    [0.298, 0.455],
    [0.289, 0.455],
    [0.284, 0.451],
    [0.284, 0.441],
  ];
  const rings = distant
    ? [0, 2, 3, 4, 5, 7, 8, 11, 13, 14, 16].map((i) => half[i])
    : half;
  const profile = rings.map(([r, y]) => new Vector2(r, y));
  const shell = new LatheGeometry(
    [...profile.map((p) => new Vector2(p.x, -p.y)).reverse(), ...profile],
    segments,
  );
  const { position, uv } = shell.attributes;
  for (let i = 0; i < position.count; i++) uv.setY(i, sideV(position.getY(i)));
  add(shell, 0xffffff);
  for (const side of [-1, 1]) {
    const cap = new LatheGeometry(
      distant
        ? [
            new Vector2(0.284, 0.441),
            new Vector2(0.276, 0.43),
            new Vector2(0, 0.43),
          ]
        : [
            new Vector2(0.284, 0.441),
            new Vector2(0.281, 0.433),
            new Vector2(0.276, 0.43),
            new Vector2(0.256, 0.43),
            new Vector2(0.25, 0.434),
            new Vector2(0.243, 0.434),
            new Vector2(0.237, 0.43),
            new Vector2(0, 0.43),
          ],
      segments,
    );
    if (side < 0) cap.rotateX(Math.PI);
    const { position, uv } = cap.attributes;
    for (let i = 0; i < position.count; i++)
      uv.setXY(
        i,
        0.5 + 0.25 * side + position.getX(i) * headScale,
        0.75 + position.getZ(i) * headScale,
      );
    add(cap, 0xffffff);
  }
  // Fill and vent plugs have different thread diameters and share the
  // bare metal swatch in the margin between the two head projections.
  function fitting(g: BufferGeometry, color: number, x: number, y: number) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.98);
    add(g, color, x, y);
  }
  for (const [x, r] of [
    [0.18, 0.039],
    [-0.195, 0.024],
  ]) {
    if (distant) {
      fitting(new CylinderGeometry(r, r * 1.2, 0.016, 8), 0x88867e, x, 0.438);
      continue;
    }
    fitting(
      new CylinderGeometry(r * 1.18, r * 1.35, 0.009, 24),
      0xb9bab6,
      x,
      0.434,
    );
    fitting(
      new TorusGeometry(r, 0.004, 8, 28).rotateX(Math.PI / 2),
      0x656051,
      x,
      0.44,
    );
    fitting(
      new CylinderGeometry(r * 0.91, r * 0.91, 0.006, 8),
      0x35393d,
      x,
      0.441,
    );
    fitting(
      new CylinderGeometry(r * 0.79, r * 0.83, 0.006, 8),
      0xbfc1b5,
      x,
      0.444,
    );
    fitting(
      new BoxGeometry(1.32 * r, 0.006, 0.009).rotateY(x * 3),
      0x777a75,
      x,
      0.45,
    );
  }
}

const size = 1024;
// Condensed cut-steel DANGER stencil. Leave bridges in the enclosed letters.
function stencil(u: number, v: number) {
  const y = 24 - v;
  if (y < 0 || y >= 48 || u < -119 || u >= 119) return false;
  const i = Math.floor((u + 119) / 40);
  const x = u + 119 - i * 40;
  if (x >= 32) return false;
  const spine = x < 8;
  switch (i) {
    case 0: {
      // D
      const r = Math.hypot(
        Math.max(0, x - 17),
        Math.max(0, Math.abs(y - 24) - 9),
      );
      return spine || (r < 15 && r >= 7 && (x < 11 || x >= 14));
    }
    case 1: {
      // A
      const d = Math.abs(x - 16) - 0.235 * y;
      return d < 5 && (d > -3 || (y >= 30 && y < 37 && Math.abs(x - 16) > 1.5));
    }
    case 2:
      return spine || x >= 24 || Math.abs(x - 4 - y * 0.5) < 4;
    case 3: {
      // G
      const r = Math.hypot(x - 16, Math.max(0, Math.abs(y - 24) - 8));
      return (
        (r < 16 && r >= 8 && (x < 16 || y < 15 || y > 21)) ||
        (y > 21 && y < 28 && x >= 16)
      );
    }
    case 4:
      return spine || y < 8 || y >= 40 || (y >= 20 && y < 27 && x < 26);
    default: {
      // R
      const r = Math.hypot(Math.max(0, x - 17), y - 14);
      return (
        spine ||
        (r <= 14 && r >= 6 && (x < 11 || x >= 14)) ||
        (y >= 24 && Math.abs(x - 15 - (y - 24) * 0.56) < 4.4)
      );
    }
  }
}

// Four wraparound warnings stay readable when the drum rolls. The diamond
// and text share the enamel UVs so they mip down without a separate decal.
function warning(x: number, y: number) {
  const u = ((x + 128) % 256) - 128;
  const v = y - 272;
  const paper = 0xfff5df,
    ink = 0x191b1e;
  if (Math.abs(u) < 75 && y >= 183 && y <= 214) {
    if (Math.abs(u) >= 72 || y < 186 || y > 211) return paper;
    return stencil(u * 1.9, (y - 198) * 2.45) ? paper : ink;
  }
  const diamond = Math.abs(u) + Math.abs(v);
  if (diamond > 55) return;
  if (diamond > 51) return paper;
  if (diamond > 43) return 0xd92716;
  // Soot-black flame with a paper knockout and an ignition line.
  if (v < -20 && v >= -24 && Math.abs(u) < 19) return ink;
  if (v < -18 || v > 31) return paper;
  const bowl = u * u + (v + 1) * (v + 1) < 18 * 18;
  const tongue = Math.abs(u + 5 - 7 * Math.sin(v * 0.14)) < (31 - v) * 0.43;
  const tip = v > 1 && v < 18 && Math.abs(u - 13) < (18 - v) * 0.39;
  const inner = Math.abs(u - 3 * Math.sin(v * 0.21)) < (6 - v) * 0.39;
  return (bowl || tongue || tip) && !inner ? ink : paper;
}

// Colour plus packed relief, roughness and exposed metal. Generate once
// for the entire batch, including the lettering and chipped enamel.
function paint() {
  const random = randomStream(13591);
  const color = new Uint8Array(size * size * 4);
  const orange = new Uint8ClampedArray(color.length);
  const finish = new Uint8Array(color.length);
  const noise = Float32Array.from({ length: 256 * 256 }, random);
  function grain(x: number, y: number) {
    const u = Math.floor(x),
      v = Math.floor(y),
      a = x - u,
      b = y - v;
    const i = (u & 255) + ((v & 255) << 8);
    const j = ((u + 1) & 255) + ((v & 255) << 8);
    return (
      (1 - b) * ((1 - a) * noise[i] + a * noise[j]) +
      b * ((1 - a) * noise[(i + 256) & 65535] + a * noise[(j + 256) & 65535])
    );
  }
  for (let y = 0; y < size; y++) {
    const side = y < 512;
    const height = Math.abs((y / size - 0.25) / 0.525);
    const band = Math.min(Math.abs(height - rib), Math.abs(height - 0.452));
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = (x % 512) - 256;
      const distance = side
        ? band
        : Math.abs(Math.hypot(u, y - 768) / (size * headScale) - 0.282);
      const wear = Math.max(0, 1 - distance * 22);
      const fine = random();
      const clouds = grain(x / 32, y / 32);
      const grit = grain(x / 6, y / 6);
      const streak = grain(x / 4, y / 64);
      const pitting = 0.32 * clouds + 0.23 * grit + 0.13 * fine + 0.41 * wear;
      const shade =
        24 * (clouds - 0.5) +
        9 * (grit - 0.5) +
        10 * (fine - 0.5) -
        21 * wear -
        10 * streak -
        (side ? Math.max(0, 0.16 - y / size) * 130 : 0);
      let red = 194 + shade,
        green = 199 + shade,
        blue = 194 + shade;
      let relief = 139 + fine * 11,
        roughness = 110 + grit * 36,
        metal = 32;
      if (side && stencil(u, y - 256) && grit + fine * 0.42 > 0.34) {
        const ink = 0.55 + grit * 0.4;
        red += (159 + shade - red) * ink;
        green += (46 + shade - green) * ink;
        blue += (30 + shade - blue) * ink;
        roughness = 165;
      }
      // A faint lap seam and abrasion on bare ridges catch grazing light.
      if (side && x < 3) {
        relief += 43;
        red *= 0.8;
        green *= 0.8;
        blue *= 0.8;
      }
      if (distance < 0.003) {
        metal = 81 + 55 * grit;
        roughness = 93;
      }
      if (pitting > 0.705) {
        // Feather oxide stains out from chips along the rolled edges.
        const stain = Math.min(1, (pitting - 0.705) * 8);
        red += (124 + fine * 28 - red) * stain;
        green += (69 + fine * 19 - green) * stain;
        blue += (37 + fine * 18 - blue) * stain;
        roughness += 75 * stain;
        relief -= 70 * stain;
        if (pitting > 0.88 || (distance < 0.0025 && grit > 0.58)) {
          red = green = blue = 110 + fine * 60;
          roughness = 92;
          metal = 196;
        }
      }
      if (!side && Math.abs(x - 512) < 10) {
        red = green = blue = 250;
        metal = 169;
        roughness = 105;
      }
      color[i] = red;
      color[i + 1] = green;
      color[i + 2] = blue;
      color[i + 3] = 255;
      // Reuse the pressed steel, bare fittings and chipped edges. Put the
      // safety bands just outside the hoops, on the flat part of the skin.
      const label = side ? warning(x, y) : undefined;
      const bandY = Math.abs(y - 256);
      const stripe = bandY >= 124 && bandY < 149;
      const black =
        side &&
        (Math.abs(bandY - 95) < 9 ||
          (stripe && (x + bandY) % 64 < 32) ||
          (bandY >= 155 && bandY < 159));
      if (label !== undefined) {
        orange[i] = (label >> 16) + shade * 0.32;
        orange[i + 1] = ((label >> 8) & 255) + shade * 0.32;
        orange[i + 2] = (label & 255) + shade * 0.32;
      } else if (metal > 150 || pitting > 0.79) {
        orange[i] = red;
        orange[i + 1] = green;
        orange[i + 2] = blue;
      } else {
        orange[i] = black ? 39 + shade * 0.45 : 255 + shade;
        orange[i + 1] = black ? 41 + shade * 0.45 : 99 + shade;
        orange[i + 2] = black ? 44 + shade * 0.45 : 21 + shade * 0.6;
      }
      orange[i + 3] = 255;
      finish[i] = relief;
      finish[i + 1] = roughness;
      finish[i + 2] = metal;
      finish[i + 3] = 255;
    }
  }
  // Short scuffs from rolling and handling, concentrated at the base.
  for (let i = 0; i < 185; i++) {
    const start = random() * size,
      row = 20 + Math.floor(random() ** 1.8 * 470);
    const slope = (random() - 0.5) * 2;
    const length = 4 + random() ** 2 * 34;
    for (let j = 0; j < length; j++) {
      const y = Math.round(row + j * slope);
      if (y < 0 || y >= 512 || random() < 0.18) continue;
      const at = (y * size + (Math.floor(start + j) % size)) * 4;
      const amount = (0.25 + 0.53 * random()) * (1 - j / length);
      for (let k = 0; k < 3; k++) {
        color[at + k] += (89 - color[at + k]) * amount;
        orange[at + k] += (89 - orange[at + k]) * amount;
      }
      finish[at] *= 1 - amount;
      finish[at + 2] = 154;
    }
  }
  return { color, finish, orange: new Uint8Array(orange.buffer) };
}

let pixels: ReturnType<typeof paint> | undefined;
export function drumMaterials() {
  const { color, finish, orange } = (pixels ??= paint());
  const map = new DataTexture(color, size, size);
  const hazard = new DataTexture(orange, size, size);
  map.colorSpace = hazard.colorSpace = SRGBColorSpace;
  const surface = new DataTexture(finish, size, size);
  for (const texture of [map, surface, hazard]) {
    texture.wrapS = RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
  }
  const drum = new MeshStandardMaterial({
    vertexColors: true,
    map,
    roughnessMap: surface,
    metalness: 1,
    metalnessMap: surface,
    bumpMap: surface,
    bumpScale: 0.00065,
  });
  const explosive = drum.clone();
  explosive.map = hazard;
  return { drum, explosive };
}
