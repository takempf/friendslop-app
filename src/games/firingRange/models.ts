import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  ExtrudeGeometry,
  Shape,
  RingGeometry,
  CircleGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Point } from "@/level/layout";
import { WEAPONS, type WeaponId } from "./weapons";

const dark = "#17212d",
  graphite = "#374553",
  alloy = "#b0c3cb",
  amber = "#ff5a19";

// Merge the coloured parts of each rigid assembly into one draw.
class Assembly {
  private parts: BufferGeometry[] = [];
  part(color: string, geometry: BufferGeometry) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    const paint = new Color(color);
    const count = part.attributes.position.count;
    const colors = new Float32BufferAttribute(new Float32Array(3 * count), 3);
    for (let i = 0; i < count; i++) colors.setXYZ(i, paint.r, paint.g, paint.b);
    this.parts.push(part.setAttribute("color", colors));
  }

  block(color: string, center: Point, size: Point, tilt = 0) {
    const thickness = Math.min(...size);
    const box =
      thickness < 0.012
        ? new BoxGeometry(...size)
        : new RoundedBoxGeometry(...size, 1, Math.min(thickness * 0.19, 0.009));
    this.part(color, box.rotateX(tilt).translate(...center));
  }

  barrel(color: string, y: number, z: number, r: number, length: number) {
    this.part(
      color,
      new CylinderGeometry(r, r, length, 16)
        .rotateX(Math.PI / 2)
        .translate(0, y, z),
    );
  }

  finish() {
    return mergeGeometries(this.parts);
  }
}

function rings(sweep: number, segments: number) {
  const face = new Assembly();
  const ivory = "#fffbeb",
    blue = "#18529d";
  const start = -sweep / 2;
  face.part(amber, new CircleGeometry(0.2, segments, start, sweep));
  for (const [a, b, color] of [
    [0.2, 0.215, dark],
    [0.215, 0.485, ivory],
    [0.485, 0.5, dark],
    [0.5, 0.8, blue],
    [0.8, 0.97, ivory],
    [0.97, 1, dark],
  ] as const)
    face.part(color, new RingGeometry(a, b, segments, 1, start, sweep));
  return face;
}

// Slice through the same paint as the intact face, with the pivot near the centroid.
export function targetShard() {
  const sweep = (2 * Math.PI) / 9;
  const piece = rings(sweep, 8);
  const outline = new Shape();
  outline.moveTo(0, 0);
  outline.absarc(0, 0, 1, -sweep / 2, sweep / 2, false);
  outline.closePath();
  piece.part(
    graphite,
    new ExtrudeGeometry(outline, {
      depth: 0.062,
      bevelEnabled: false,
      curveSegments: 4,
    }).translate(0, 0, -0.064),
  );
  return piece.finish().translate(-0.64, 0, 0.032).scale(0.66, 0.66, 1);
}

export function targetFace() {
  const face = rings(2 * Math.PI, 64);
  // The scoring plane is exactly z=0, even when the plate turns edge on.
  face.barrel(dark, 0, -0.034, 1, 0.064);
  for (let i = 0; i < 32; i++) {
    const length = i % 4 === 0 ? 0.1 : 0.045;
    face.part(
      dark,
      new BoxGeometry(0.016, length, 0.004)
        .translate(0, 0.945 - length / 2, 0.003)
        .rotateZ((i * Math.PI) / 16),
    );
  }
  for (const s of [-1, 1])
    face.part(
      amber,
      new BoxGeometry(0.085, 1.23, 0.01)
        .rotateZ((s * Math.PI) / 4)
        .translate(0, 0, -0.069),
    );
  return face.finish().scale(0.6, 0.75, 1);
}

export function trolley() {
  const kit = new Assembly();
  kit.block(graphite, [0, 0, 0], [0.24, 0.12, 2.18]);
  kit.block(alloy, [0, -0.064, 0], [0.25, 0.03, 2.12]);
  for (const s of [-1, 1]) {
    kit.block(dark, [0, 0, 1.05 * s], [0.27, 0.16, 0.09]);
    kit.block(amber, [0.14, 0, 1.05 * s], [0.015, 0.096, 0.05]);
  }
  return kit.finish();
}

export function suspension() {
  const kit = new Assembly();
  kit.block(dark, [0, 0, 0], [0.065, 1, 0.065]);
  kit.block(alloy, [0.034, 0, 0], [0.02, 1, 0.049]);
  kit.block(graphite, [0, 0.41, 0], [0.14, 0.28, 0.14]);
  kit.block(amber, [0, 0.294, 0], [0.148, 0.034, 0.148]);
  kit.block(dark, [0, 0.518, 0], [0.34, 0.075, 0.29]);
  return kit.finish();
}

export function clamp() {
  const kit = new Assembly();
  kit.block(alloy, [0, 0.772, -0.026], [0.23, 0.12, 0.14]);
  kit.block(graphite, [0, 0.856, -0.026], [0.8, 0.13, 0.2]);
  kit.block(dark, [0, 0.856, 0.079], [0.72, 0.096, 0.02]);
  for (const s of [-1, 1])
    kit.block(alloy, [s * 0.36, 0.856, -0.026], [0.045, 0.14, 0.21]);
  return kit.finish();
}

export function glove() {
  const kit = new Assembly();
  kit.block(graphite, [0.014, -0.147, 0.079], [0.11, 0.109, 0.116], -0.23);
  kit.block("#455666", [0.04, -0.18, 0.19], [0.085, 0.09, 0.18], 0.26);
  kit.block(dark, [0.032, -0.166, 0.139], [0.096, 0.095, 0.042], 0.26);
  for (let i = 0; i < 4; i++)
    kit.block(
      "#283641",
      [-0.009, -0.09 - i * 0.026, 0.022 + i * 0.004],
      [0.101, 0.025, 0.055],
      -0.12,
    );
  kit.block(graphite, [-0.043, -0.127, 0.071], [0.044, 0.052, 0.095], 0.45);
  return kit.finish();
}

export function gunBody(weapon: WeaponId) {
  const kit = new Assembly();
  const pistol = weapon === "falcon9",
    rifle = weapon === "dragon";
  const paint = WEAPONS[weapon].color;
  const accent = rifle ? "#ff9d35" : pistol ? "#76f3d7" : "#5fcbff";
  const nose = pistol ? -0.13 : rifle ? -0.29 : -0.19;
  const tail = pistol ? 0.125 : rifle ? 0.26 : 0.17;
  const mid = (nose + tail) / 2,
    length = tail - nose;
  kit.block(graphite, [0, -0.024, mid], [0.085, 0.069, length]);
  kit.block(paint, [0, 0.025, mid], [0.096, 0.069, length]);
  kit.block(dark, [0, -0.115, 0.072], [0.073, 0.18, 0.087], -0.19);
  kit.block(graphite, [0, -0.198, 0.089], [0.081, 0.027, 0.097], -0.14);
  kit.block(graphite, [0, -0.093, -0.012], [0.03, 0.013, 0.1]);
  kit.block(graphite, [0, -0.072, -0.06], [0.03, 0.048, 0.014]);
  kit.block(dark, [0, -0.071, -0.008], [0.014, 0.033, 0.017], 0.27);
  for (let i = 0; i < 5; i++) {
    kit.block(
      graphite,
      [0, 0.026, tail - 0.023 - i * 0.013],
      [0.1, 0.045, 0.006],
      0.25,
    );
    kit.block(
      graphite,
      [0, -0.119 - i * 0.014, 0.073 + i * 0.0026],
      [0.077, 0.005, 0.082],
      -0.19,
    );
  }
  kit.barrel(dark, 0.018, nose - 0.017, 0.029, 0.038);
  const muzzle = pistol ? -0.18 : rifle ? -0.46 : -0.31;
  kit.barrel(graphite, 0.018, (nose + muzzle) / 2, 0.02, nose - muzzle);
  kit.barrel(dark, 0.018, muzzle + 0.015, 0.026, 0.032);
  kit.barrel("#080e14", 0.018, muzzle - 0.002, 0.016, 0.004);
  for (const s of [-1, 1]) {
    kit.block(dark, [s * 0.026, 0.067, tail - 0.018], [0.019, 0.024, 0.03]);
    kit.block(accent, [s * 0.026, 0.071, tail - 0.002], [0.009, 0.008, 0.004]);
    kit.block(accent, [s * 0.048, 0.025, 0.006], [0.005, 0.012, 0.041]);
  }
  kit.block(dark, [0, 0.068, nose + 0.021], [0.017, 0.026, 0.022]);
  kit.block(accent, [0, 0.076, nose + 0.033], [0.009, 0.01, 0.003]);
  if (!pistol) {
    const stock = rifle ? 0.34 : 0.237;
    kit.block(paint, [0, -0.008, stock], [0.078, 0.104, 0.176]);
    kit.block(dark, [0, -0.022, stock + 0.081], [0.086, 0.14, 0.027]);
    kit.block(
      graphite,
      [0, -0.113, rifle ? 0.196 : -0.11],
      [0.063, 0.16, 0.087],
      0.08,
    );
    kit.block(dark, [0, 0.058, -0.07], [0.078, 0.016, 0.18]);
    for (let i = 0; i < 6; i++) {
      kit.block(
        graphite,
        [0, 0.069, -0.005 - i * 0.025],
        [0.084, 0.015, 0.014],
      );
      kit.block(
        dark,
        [0, 0.021, nose + 0.02 + i * 0.019],
        [0.099, 0.034, 0.009],
      );
    }
  }
  if (rifle) {
    kit.block(graphite, [0, 0.081, 0.095], [0.057, 0.066, 0.136]);
    kit.barrel(dark, 0.125, 0.086, 0.041, 0.223);
    for (const z of [-0.02, 0.185])
      kit.barrel(graphite, 0.125, z, 0.049, 0.039);
    kit.barrel("#142938", 0.125, 0.206, 0.037, 0.007);
    kit.barrel("#397385", 0.125, 0.21, 0.024, 0.002);
  }
  return kit.finish();
}
