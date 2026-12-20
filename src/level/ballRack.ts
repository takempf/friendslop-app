import {
  BufferGeometry,
  Float32BufferAttribute,
  ShapeUtils,
  Vector2,
} from "three";
import {
  BALL_RADIUS,
  RACK_DEPTH,
  RACK_DIVOT_DEPTH,
  RACK_HEIGHT,
  RACK_SLOT_OFFSETS,
  RACK_WIDTH,
  RACK_Z,
} from "@/constants/basketball";

// The top and the bowls share their rim vertices. Use the same indexed
// surface for rendering and physics so empty slots can catch loose balls.
export function ballRack(x: number) {
  const half = RACK_WIDTH / 2;
  const front = RACK_DEPTH / 2;
  const bevel = 0.016;
  const radius = BALL_RADIUS + 0.008;
  const sides = 40;
  const rings = 8;
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [];
  // Local coordinates run across the counter and away from the court.
  function vertex(u: number, v: number, h: number, nx = 0, ny = 1, nz = 0) {
    positions.push(x + u, h, RACK_Z - v);
    normals.push(nx, ny, nz);
    // Wrap the grain down the front and keep its projection flat across the bowls.
    const drop = v < bevel - front ? RACK_HEIGHT - h : 0;
    uvs.push((x + u) / 2, (v - RACK_Z - drop) / 2);
    return positions.length / 3 - 1;
  }
  const outline = [
    new Vector2(-half, bevel - front),
    new Vector2(half, bevel - front),
    new Vector2(half, front),
    new Vector2(-half, front),
  ];
  const circle = Array.from({ length: sides }, (_, i) => {
    const a = (i * 2 * Math.PI) / sides;
    return new Vector2(Math.cos(a), Math.sin(a));
  });
  const mouths = RACK_SLOT_OFFSETS.map((u) =>
    circle.map((p) => new Vector2(u + radius * p.x, radius * p.y)),
  );
  const indices = ShapeUtils.triangulateShape(outline, mouths).flat();
  for (const p of [...outline, ...mouths.flat()]) vertex(p.x, p.y, RACK_HEIGHT);
  for (const [slot, u] of RACK_SLOT_OFFSETS.entries()) {
    let outer = outline.length + slot * sides;
    // A gently dished profile with horizontal tangents at the base and lip.
    for (let j = rings - 1; j > 0; j--) {
      const t = j / rings;
      const r = t * radius;
      const h = RACK_HEIGHT - RACK_DIVOT_DEPTH * (1 - t ** 3) ** 2;
      const slope = (6 * RACK_DIVOT_DEPTH * t ** 2 * (1 - t ** 3)) / radius;
      const ny = 1 / Math.hypot(1, slope);
      const inner = positions.length / 3;
      for (const [i, p] of circle.entries()) {
        vertex(
          u + r * p.x,
          r * p.y,
          h,
          -p.x * slope * ny,
          ny,
          p.y * slope * ny,
        );
        const k = (i + 1) % sides;
        indices.push(
          outer + i,
          outer + k,
          inner + i,
          inner + i,
          outer + k,
          inner + k,
        );
      }
      outer = inner;
    }
    const base = vertex(u, 0, RACK_HEIGHT - RACK_DIVOT_DEPTH);
    for (let i = 0; i < sides; i++)
      indices.push(outer + i, outer + ((i + 1) % sides), base);
  }

  // Roll just the exposed front edge. The ends meet the jambs squarely.
  const back = vertex(-half, front, 0, 0, 0, -1);
  vertex(half, front, 0, 0, 0, -1);
  let left = 0;
  function row(v: number, h: number, angle: number) {
    const a = Math.cos(angle),
      b = Math.sin(angle);
    const next = vertex(-half, v, h, 0, a, b);
    vertex(half, v, h, 0, a, b);
    indices.push(left, next, left + 1, left + 1, next, next + 1);
    indices.push(back, next, left, back + 1, left + 1, next + 1);
    left = next;
  }
  for (let i = 1; i <= 4; i++) {
    const a = (i * Math.PI) / 8;
    row(
      bevel * (1 - Math.sin(a)) - front,
      RACK_HEIGHT - bevel * (1 - Math.cos(a)),
      a,
    );
  }
  row(-front, 0, Math.PI / 2);
  // Close the concealed ends, back and underside.
  indices.push(back, 0, 3, back + 1, 2, 1, back, 3, 2, back, 2, back + 1);
  indices.push(left, back, left + 1, left + 1, back, back + 1);
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return geometry;
}
