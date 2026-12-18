import { Vector3 } from "three";
import { expect, it } from "vitest";
import { crateFaces, crateHalf, thickness } from "./crate";
import { plywood } from "./plywood";
import { fractureSheet } from "./woodFracture";

it("builds the hollow case from six continuous sheets with layered, beveled edges", () => {
  expect(crateFaces).toHaveLength(6);
  for (const face of crateFaces) {
    const sheet = plywood(face);
    const { position, normal, color } = sheet.attributes;
    const edges = new Set<number>();
    const front = new Set<string>();
    for (let i = 0; i < position.count; i++) {
      if (normal.getZ(i) === 1)
        front.add([position.getX(i), position.getY(i)].join(","));
      if (normal.getZ(i) === 0) edges.add(color.getX(i));
    }
    // Four corners and a single shared centre cover the whole veneer.
    expect(front.size).toBe(5);
    expect(edges.size).toBeGreaterThanOrEqual(3);
    sheet.dispose();
  }
});

it.each(crateFaces.map((face, i) => ({ ...face, i })))(
  "tears face $i through the shot, keeping the grain and total sheet volume",
  (face) => {
    const { rotation, shift } = face;
    const hit = new Vector3(0.141, -0.107, crateHalf).applyQuaternion(rotation);
    const incoming = new Vector3(0, 0, -1).applyQuaternion(rotation);
    const { normal, pieces } = fractureSheet(face, hit);
    expect(normal.dot(incoming)).toBeCloseTo(-1);
    const seam = pieces.filter(({ geometry, rotation, center }) => {
      const vertex = new Vector3();
      const { position, uv } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        vertex
          .fromBufferAttribute(position, i)
          .applyQuaternion(rotation)
          .add(center);
        if (vertex.distanceTo(hit) < 1e-6) {
          expect(uv.getX(i)).toBeCloseTo(0.141 + shift.x, 5);
          expect(uv.getY(i)).toBeCloseTo(-0.107 + shift.y, 5);
          return true;
        }
      }
      return false;
    });
    expect(seam.length).toBeGreaterThanOrEqual(3);
    expect(pieces.reduce((sum, p) => sum + p.volume, 0)).toBeCloseTo(
      face.area * thickness,
      7,
    );
    expect(pieces.every((p) => p.rotation.equals(rotation))).toBe(true);
    for (const p of pieces) p.geometry.dispose();
  },
);

it("recreates the same jagged cuts at a corner without degenerate physics bodies", () => {
  const cut = () => fractureSheet(crateFaces[1], new Vector3(0.38, 0.38, 0.38));
  const first = cut();
  const second = cut();
  expect(first.normal.x).toBeCloseTo(1);
  for (const [i, piece] of first.pieces.entries()) {
    const repeat = second.pieces[i];
    expect(Math.min(...piece.half.toArray())).toBeGreaterThan(0);
    expect(piece.hull.every(Number.isFinite)).toBe(true);
    expect(piece.volume).toBeGreaterThan(0);
    expect(piece.geometry.attributes.position.array).toEqual(
      repeat.geometry.attributes.position.array,
    );
    piece.geometry.dispose();
    repeat.geometry.dispose();
  }
});
