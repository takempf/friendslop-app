import {
  BoxGeometry,
  ExtrudeGeometry,
  Shape,
  RingGeometry,
  CircleGeometry,
} from "three";
import { TARGET_RADIUS } from "@/constants/range";
import { Assembly } from "./assembly";
const dark = "#17212d",
  graphite = "#374553",
  alloy = "#b0c3cb",
  amber = "#ff5a19";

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
  return piece
    .finish()
    .translate(-0.64, 0, 0.032)
    .scale(TARGET_RADIUS, TARGET_RADIUS, 1);
}

export function targetFace() {
  const face = rings(2 * Math.PI, 64);
  // The scoring plane is exactly z=0, even when the plate turns edge on.
  face.barrel(dark, 0, -0.034, 1, 0.064, 64);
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
  return face.finish().scale(TARGET_RADIUS, TARGET_RADIUS, 1);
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
  kit.block(alloy, [0, 0.735, -0.026], [0.18, 0.165, 0.14]);
  kit.block(graphite, [0, 0.856, -0.026], [0.8, 0.13, 0.2]);
  kit.block(dark, [0, 0.856, 0.079], [0.72, 0.096, 0.02]);
  for (const s of [-1, 1])
    kit.block(alloy, [s * 0.36, 0.856, -0.026], [0.045, 0.14, 0.21]);
  return kit.finish();
}
