import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BOARD_WIDTH,
  BOARD_HEIGHT,
  BOARD_THICKNESS,
  SCREEN_THICKNESS,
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

// The controls have the backboard's outline but a much shallower enclosure.
export function screenHousing(
  width = BOARD_WIDTH,
  height = BOARD_HEIGHT,
  corner = 0.085,
) {
  const edge = 0.005;
  const depth = SCREEN_THICKNESS - 2 * edge;
  const shape = roundedRect(width - 2 * edge, height - 2 * edge, corner - edge);
  const shell = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelSize: edge,
    bevelThickness: edge,
    bevelSegments: 5,
    curveSegments: 12,
  }).translate(0, 0, -depth / 2);

  // Extrusion splits the normals at every triangle. Weld the untextured
  // shell and use the radius of the rounded edge as its normal, including
  // around the corners. This keeps the two broad faces exactly flat.
  shell.deleteAttribute("normal");
  shell.deleteAttribute("uv");
  const geometry = mergeVertices(shell);
  const positions = geometry.getAttribute("position");
  const normals = new THREE.Float32BufferAttribute(
    new Float32Array(positions.count * 3),
    3,
  );
  const x = width / 2 - corner,
    y = height / 2 - corner;
  const { clamp } = THREE.MathUtils;
  const n = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    n.fromBufferAttribute(positions, i);
    n.x -= clamp(n.x, -x, x);
    n.y -= clamp(n.y, -y, y);
    const radius = Math.hypot(n.x, n.y);
    const radial = radius > corner - edge ? 1 - (corner - edge) / radius : 0;
    n.set(
      n.x * radial,
      n.y * radial,
      n.z - clamp(n.z, -depth / 2, depth / 2),
    ).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  geometry.setAttribute("normal", normals);
  return geometry;
}
