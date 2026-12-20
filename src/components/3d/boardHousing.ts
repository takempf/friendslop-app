import * as THREE from "three";
import {
  BOARD_WIDTH,
  BOARD_HEIGHT,
  BOARD_THICKNESS,
} from "@/constants/basketball";

// One closed contour for the bevel and both edges of each painted strip.
export function roundedRect(w: number, h: number, radius: number, stroke = 0) {
  const path = new THREE.Shape();
  const x = w / 2 - radius,
    y = h / 2 - radius;
  const half = Math.PI / 2;
  path.absarc(x, y, radius, 0, half, false);
  path.absarc(-x, y, radius, half, 2 * half, false);
  path.absarc(-x, -y, radius, 2 * half, 3 * half, false);
  path.absarc(x, -y, radius, 3 * half, 4 * half, false);
  path.closePath();
  if (stroke) {
    const inside = roundedRect(w - 2 * stroke, h - 2 * stroke, radius - stroke);
    path.holes.push(new THREE.Path(inside.getPoints(6).reverse()));
  }
  return path;
}

const bevel = 0.009;
export const board = roundedRect(
  BOARD_WIDTH - 2 * bevel,
  BOARD_HEIGHT - 2 * bevel,
  0.085 - bevel,
);
export const extrusion = {
  depth: BOARD_THICKNESS - 2 * bevel,
  bevelSize: bevel,
  bevelThickness: bevel,
  bevelSegments: 4,
  curveSegments: 6,
};
