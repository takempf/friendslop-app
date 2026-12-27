import type { BufferGeometry } from "three";

// Linear sRGB at normal incidence, integrated over D65. The measurements,
// coating model and limits are in docs/weapons/hadley-kestrel.md.
export const metalF0 = {
  iron: [0.52966, 0.51328, 0.49405],
  stainless: [0.66935, 0.63897, 0.59818],
  brass: [0.90966, 0.77834, 0.42269],
  // Cu2O on 70/30 brass, 6 nm effective thickness (see coating model).
  agedBrass: [0.90042, 0.61625, 0.16355],
  nickel: [0.69708, 0.64055, 0.56303],
  copper: [0.93171, 0.62275, 0.52213],
  magnetite: [0.16462, 0.16201, 0.1688],
  // Effective Fe3O4 on Fe, 460 ± 40 nm. One possible blue, not bulk oxide.
  blued: [0.16631, 0.18423, 0.23484],
} as const satisfies Record<string, readonly [number, number, number]>;

// Artist controls. Coverage mixes *linear conductor reflectances*. Even
// polished-through edges remain metal. Roughness is perceptual (Three GGX).
export const kestrelSurfaces = {
  A: { substrate: "iron", film: "blued", coverage: 1, roughness: 0.149 },
  B: { substrate: "iron", film: "magnetite", coverage: 0.68, roughness: 0.32 },
  C: {
    substrate: "stainless",
    film: "magnetite",
    coverage: 0,
    roughness: 0.305,
  },
  edgePolish: 0.65,
  drum: { roughness: 0.32, rearRoughness: 0.43 },
  brass: {
    finish: "agedBrass",
    roughness: 0.215,
    headRoughness: 0.168,
    mouthTransmission: [0.74, 0.61, 0.49],
  },
  nickel: { roughness: 0.235 },
  copper: { roughness: 0.245 },
} as const;

// Existing linear byte swatches in the Blender mesh are stable part IDs.
// Unmarked steel and rubber retain the atlas colour, with white vertices.
function kestrelAlloy(r: number, g: number, b: number) {
  const id =
    (Math.round(r * 255) << 16) |
    (Math.round(g * 255) << 8) |
    Math.round(b * 255);
  switch (id) {
    case 0xc95a11:
      return metalF0[kestrelSurfaces.brass.finish];
    case 0x531506:
      return metalF0.copper;
    case 0x968f81: // live cup
    case 0x241d16: // punched cup
      return metalF0.nickel;
  }
}

// Resolve the Blender colour IDs once, before the first upload. The white
// case-head chart supplies relief and occlusion, including the stamped text.
// Both the cylinder and the particle batch draw this same Case geometry.
const tinted = ["Round", "Case", "Distant", "Loader"] as const;
export function applyKestrelAlloys(
  kestrel: Record<(typeof tinted)[number], BufferGeometry>,
) {
  for (const part of tinted) {
    const { color, position, uv } = kestrel[part].attributes;
    for (let i = 0; i < color.count; i++) {
      const alloy = kestrelAlloy(color.getX(i), color.getY(i), color.getZ(i));
      if (!alloy) continue;
      color.setXYZ(i, alloy[0], alloy[1], alloy[2]);
      // Slide only the two mouth rings onto the heat band of the casing
      // swatch. Interpolating a dark vertex colour would tint the whole case.
      if (part === "Case" && position.getZ(i) < -0.032)
        uv.setY(i, 923 / 1024 + (uv.getY(i) - 904 / 1024) * 0.25);
    }
  }
}
