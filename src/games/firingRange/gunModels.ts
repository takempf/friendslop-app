import {
  DataTexture,
  EquirectangularReflectionMapping,
  ExtrudeGeometry,
  LinearFilter,
  Path,
  Shape,
  TorusGeometry,
  Vector3,
} from "three";
import { Assembly } from "./assembly";
import { WEAPONS, type WeaponId } from "./weapons";

const black = "#12151a",
  rubber = "#23262a",
  polymer = "#242a32",
  steel = "#404951",
  edge = "#606973",
  chrome = "#e8eff6";
export const boreY = 0.016;

// Reach the rear stop within one 60 Hz frame, dwell briefly and spring
// forward before the next trigger press can fire.
export function slideTravel(age: number) {
  if (age <= 0 || age >= 0.105) return 0;
  const stroke = 0.038;
  if (age < 0.016) return stroke * (1 - (1 - age / 0.016) ** 2);
  const progress = Math.max(0, (age - 0.026) / 0.079);
  return stroke * 0.5 * (1 + Math.cos(progress * Math.PI));
}

// A local reflection map gives the chrome bright ceiling panels, a dark
// horizon and a soft floor bounce even when dynamic shadows are disabled.
export function gunEnvironment() {
  const w = 256,
    h = w / 2;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const elevation = (y + 0.5) / h;
      const panel = elevation > 0.64 && elevation < 0.91 && x % 32 < 26;
      const band = elevation > 0.47 && elevation < 0.52;
      const light = panel
        ? 255
        : band
          ? 8
          : elevation < 0.47
            ? 28 + 74 * elevation
            : 50 + 65 * (1 + Math.cos((x * Math.PI) / 32));
      pixels.set(
        [light * 0.92, light, Math.min(255, light * 1.08), 255],
        4 * (x + w * y),
      );
    }
  const map = new DataTexture(pixels, w, h);
  map.mapping = EquirectangularReflectionMapping;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Profiles are drawn in the side elevation (z,y) with the muzzle to the left.
function profile(
  kit: Assembly,
  color: string,
  shape: Shape,
  width: number,
  bevel = 0.002,
) {
  const mesh = new ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  });
  kit.part(
    color,
    mesh.rotateY(-Math.PI / 2).translate(width / 2 - bevel, 0, 0),
  );
}

function grip(kit: Assembly, pistol: boolean) {
  const guard = new Shape();
  guard.moveTo(-0.045, -0.016);
  guard.lineTo(0.03, -0.016);
  guard.lineTo(0.03, -0.05);
  guard.lineTo(-0.032, -0.05);
  guard.quadraticCurveTo(-0.045, -0.05, -0.045, -0.036);
  guard.closePath();
  const cut = new Path();
  cut.moveTo(-0.04, -0.022);
  cut.lineTo(-0.04, -0.036);
  cut.quadraticCurveTo(-0.04, -0.045, -0.031, -0.045);
  cut.lineTo(0.022, -0.045);
  cut.lineTo(0.022, -0.022);
  cut.closePath();
  guard.holes.push(cut);
  profile(kit, black, guard, 0.016, 0.001);
  kit.block(steel, [0, -0.031, -0.003], [0.009, 0.021, 0.008], 0.31);
  kit.block(black, [0, -0.075, 0.055], [0.033, 0.123, 0.054], -0.25, 0.009);
  kit.block(rubber, [0, -0.081, 0.057], [0.038, 0.094, 0.052], -0.25, 0.009);
  kit.block(
    pistol ? steel : black,
    [0, -0.132, 0.07],
    [0.04, 0.012, 0.059],
    -0.08,
  );
  for (let i = 0; i < 9; i++)
    kit.block(
      black,
      [0, -0.05 - i * 0.008, 0.049 + i * 0.002],
      [0.039, 0.0025, 0.033],
      -0.25,
    );
}

function sights(kit: Assembly, rear: number, front: number, y: number) {
  kit.block(black, [0, y - 0.006, rear], [0.032, 0.009, 0.019]);
  for (const s of [-1, 1]) {
    kit.block(black, [s * 0.011, y, rear], [0.009, 0.013, 0.017]);
    kit.block(
      "#ecf1e6",
      [s * 0.011, y + 0.002, rear + 0.009],
      [0.003, 0.003, 0.0015],
    );
  }
  kit.block(black, [0, y - 0.002, front], [0.006, 0.016, 0.014]);
  kit.block("#ff742b", [0, y + 0.001, front + 0.007], [0.003, 0.006, 0.001]);
}

function slide() {
  const kit = new Assembly();
  kit.block(chrome, [0, 0.017, -0.027], [0.038, 0.036, 0.21], 0, 0.006);
  kit.block("#c5ced7", [0, 0.034, -0.027], [0.022, 0.004, 0.196]);
  kit.block(steel, [0, 0.016, 0.078], [0.026, 0.025, 0.003]);
  kit.block("#49525c", [0.004, 0.035, -0.018], [0.024, 0.003, 0.043]);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++)
      kit.block(
        "#727d8b",
        [s * 0.019, 0.016, 0.069 - i * 0.005],
        [0.001, 0.024, 0.002],
        -0.2,
      );
    kit.block("#ffffff", [s * 0.019, 0.007, -0.047], [0.0008, 0.002, 0.151]);
  }
  sights(kit, 0.059, -0.114, 0.043);
  return kit.finish();
}

function falcon(kit: Assembly) {
  kit.block(polymer, [0, -0.011, -0.013], [0.035, 0.023, 0.187], 0, 0.005);
  kit.block(black, [0, 0.0002, -0.019], [0.036, 0.003, 0.188]);
  kit.block(steel, [-0.019, -0.009, 0.018], [0.006, 0.006, 0.026]);
  kit.barrel(steel, boreY, -0.085, 0.011, 0.108, 24);
  kit.barrel(black, 0, -0.108, 0.005, 0.05);
}

function cmp(kit: Assembly) {
  // Continuous soft shell around the upper, with a narrow seam and vent row.
  kit.block(polymer, [0, 0.014, -0.068], [0.057, 0.073, 0.333], 0, 0.019);
  kit.block(black, [0, -0.014, -0.071], [0.055, 0.017, 0.312], 0, 0.007);
  kit.block(rubber, [0, -0.024, -0.179], [0.056, 0.031, 0.111], 0, 0.012);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++)
      kit.block(
        black,
        [s * 0.0285, 0.016, -0.205 + 0.014 * i],
        [0.002, 0.02, 0.006],
        -0.19,
      );
    kit.block(steel, [s * 0.021, -0.001, 0.154], [0.01, 0.016, 0.164]);
  }
  kit.block(black, [0.0285, 0.02, -0.039], [0.002, 0.02, 0.054]);
  kit.block(polymer, [0, -0.033, 0.238], [0.049, 0.116, 0.036], -0.08, 0.012);
  kit.block(black, [0, -0.031, 0.254], [0.05, 0.107, 0.013], -0.08, 0.006);
  kit.block(black, [0, -0.095, -0.092], [0.033, 0.172, 0.051], 0.1, 0.005);
  kit.block(steel, [0, -0.178, -0.1], [0.036, 0.012, 0.053], 0.1);
  kit.block(polymer, [0, -0.034, -0.086], [0.047, 0.049, 0.068]);
  kit.barrel(black, boreY, -0.263, 0.014, 0.098);
  kit.barrel(steel, boreY, -0.248, 0.021, 0.036);
  kit.barrel(black, boreY, -0.296, 0.018, 0.036);
  sights(kit, 0.065, -0.2, 0.058);
}

function dragon(kit: Assembly) {
  const finish = "#464846";
  kit.block(finish, [0, -0.002, -0.028], [0.045, 0.059, 0.262]);
  kit.barrel(steel, 0.026, -0.024, 0.022, 0.24, 24);
  kit.block(black, [0, 0.019, -0.034], [0.047, 0.006, 0.228]);
  // Two curved edges and a flared floor plate give the magazine its sweep.
  const magazine = new Shape();
  magazine.moveTo(-0.057, -0.026);
  magazine.quadraticCurveTo(-0.056, -0.132, -0.121, -0.215);
  magazine.lineTo(-0.198, -0.179);
  magazine.quadraticCurveTo(-0.144, -0.11, -0.144, -0.026);
  magazine.closePath();
  profile(kit, polymer, magazine, 0.033, 0.003);
  kit.block(black, [0, -0.197, -0.16], [0.039, 0.014, 0.091], 0.44);
  for (let i = 0; i < 3; i++) {
    const z = -0.076 - i * 0.024;
    const rib = new Shape();
    rib.moveTo(z, -0.045);
    rib.quadraticCurveTo(z - 0.008, -0.12, z - 0.05, -0.19 + i * 0.012);
    rib.lineTo(z - 0.057, -0.186 + i * 0.012);
    rib.quadraticCurveTo(z - 0.015, -0.12, z - 0.007, -0.045);
    rib.closePath();
    profile(kit, steel, rib, 0.036, 0.0008);
  }

  kit.barrel(black, boreY, -0.333, 0.012, 0.358);
  kit.block(polymer, [0, -0.004, -0.246], [0.053, 0.055, 0.184], 0, 0.009);
  kit.barrel(finish, 0.039, -0.249, 0.017, 0.193);
  kit.barrel(black, 0.04, -0.35, 0.012, 0.058);
  kit.block(steel, [0, 0.027, -0.373], [0.027, 0.061, 0.027], 0.36);
  kit.block(black, [0, 0.009, -0.332], [0.056, 0.08, 0.013]);
  kit.barrel(steel, boreY, -0.514, 0.016, 0.06);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++)
      kit.block(
        black,
        [s * 0.0265, 0.008, -0.307 + 0.03 * i],
        [0.002, 0.01, 0.021],
      );
    for (const z of [-0.135, 0.078])
      kit.block(edge, [s * 0.023, -0.003, z], [0.003, 0.007, 0.007]);
  }
  kit.block(black, [0, 0.04, -0.461], [0.018, 0.058, 0.024], 0.2);
  kit.part(
    steel,
    new TorusGeometry(0.014, 0.003, 6, 24).translate(0, 0.066, -0.466),
  );
  kit.block(polymer, [0, 0.046, 0.06], [0.031, 0.027, 0.033]);
  sights(kit, 0.06, -0.466, 0.066);
  // Open folding stock with a slim cheek rest and a rubber heel.
  kit.block(black, [0, -0.006, 0.105], [0.05, 0.067, 0.035]);
  kit.block(finish, [0, 0.007, 0.218], [0.031, 0.023, 0.22], 0.055);
  kit.block(polymer, [0, 0.018, 0.227], [0.043, 0.029, 0.153], 0.055, 0.011);
  kit.block(finish, [0, -0.056, 0.225], [0.021, 0.017, 0.24], 0.31);
  kit.block(rubber, [0, -0.046, 0.337], [0.045, 0.133, 0.029], -0.1, 0.009);
}

export function gunModel(weapon: WeaponId) {
  const kit = new Assembly();
  grip(kit, weapon === "falcon9");
  const build = { falcon9: falcon, dragon, cmp150: cmp };
  build[weapon](kit);
  kit.barrel(
    "#080a0d",
    boreY,
    WEAPONS[weapon].muzzleZ + 0.001,
    0.007,
    0.002,
    24,
  );
  const body = kit.finish();
  const moving = weapon === "falcon9" ? slide() : undefined;
  body.computeBoundingBox();
  const bounds = body.boundingBox!.clone();
  if (moving) {
    moving.computeBoundingBox();
    bounds.union(moving.boundingBox!);
  }
  const center = bounds.getCenter(new Vector3()).toArray();
  const halfSize = bounds.getSize(new Vector3()).multiplyScalar(0.5).toArray();
  return { body, slide: moving, center, halfSize };
}

export function glove() {
  const kit = new Assembly();
  kit.block(
    polymer,
    [0.019, -0.084, 0.076],
    [0.073, 0.088, 0.078],
    -0.21,
    0.019,
  );
  kit.block(steel, [0.045, -0.132, 0.196], [0.082, 0.086, 0.18], 0.32, 0.021);
  kit.block(black, [0.035, -0.111, 0.128], [0.084, 0.083, 0.036], 0.32, 0.012);
  for (let i = 0; i < 3; i++)
    kit.block(
      "#313940",
      [-0.003, -0.064 - i * 0.021, 0.028 + i * 0.005],
      [0.069 - i * 0.004, 0.022, 0.04],
      -0.18,
      0.009,
    );
  kit.block(
    polymer,
    [0.023, -0.036, 0.008],
    [0.023, 0.023, 0.076],
    -0.1,
    0.009,
  );
  kit.block(steel, [-0.026, -0.067, 0.064], [0.028, 0.031, 0.075], 0.45, 0.013);
  return kit.finish();
}
