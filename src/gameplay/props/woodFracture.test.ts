import { Texture, Vector3 } from "three";
import { expect, it } from "vitest";
import { crateFaces, crateHalf, thickness } from "./crate";
import { plywood, puncture } from "./plywood";
import { woodPatch } from "./woodImpact";
import { fractureSheet } from "./woodFracture";
import { FractureMesh } from "./FractureMesh";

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

it("clips torn fibres at a seam without shifting the bore on either side of a sheet", () => {
  const face = crateFaces[0];
  for (const side of [-1, 1]) {
    const point = new Vector3(
      crateHalf - 0.01,
      0,
      face.offset + (side * thickness) / 2,
    );
    const hit = { id: "edge", point, damage: 1 };
    const {
      position,
      normal,
      uv,
      woodPatch: patch,
    } = puncture(face, hit, 0).attributes;
    for (let i = 0; i < position.count; i++) {
      expect(normal.getZ(i)).toBe(side);
      expect(patch.getX(i)).toBe(woodPatch(hit.id));
      expect(position.getX(i)).toBeLessThanOrEqual(crateHalf + 1e-6);
      const span = Math.abs(position.getY(i)) * 2;
      expect(point.x + span * (uv.getX(i) - 0.5)).toBeCloseTo(
        position.getX(i),
        6,
      );
    }
  }
});

it.each(crateFaces.map((face, i) => ({ ...face, i })))(
  "tears face $i through the shot, keeping the grain and total sheet volume",
  (face) => {
    const { rotation, shift } = face;
    const hit = new Vector3(0.141, -0.107, crateHalf).applyQuaternion(rotation);
    const incoming = new Vector3(0, 0, -1).applyQuaternion(rotation);
    const cut = fractureSheet(face, hit);
    const { normal, pieces } = cut;
    const mesh = new FractureMesh(new Texture());
    mesh.fill(cut);
    expect(normal.dot(incoming)).toBeCloseTo(-1);
    const seam = pieces.filter(({ rotation, center }, index) => {
      const vertex = new Vector3();
      const { position, uv, piece } = mesh.geometry.attributes;
      for (let i = 0; i < mesh.geometry.drawRange.count; i++) {
        if (piece.getX(i) !== index) continue;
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
    mesh.dispose();
  },
);

it("matches Three's face normals when reusing a large buffer for a smaller split", () => {
  const mesh = new FractureMesh(new Texture());
  const hit = new Vector3(0.02, 0.04, crateHalf);
  mesh.fill(fractureSheet(crateFaces[0], hit));
  const { geometry } = mesh;
  const originalCount = geometry.drawRange.count;
  mesh.fill(fractureSheet(crateFaces[0], hit, 0, "blast"));
  expect(mesh.geometry).toBe(geometry);
  expect(geometry.drawRange.count).toBeLessThan(originalCount);
  const generated = geometry.attributes.normal.array.slice(
    0,
    geometry.drawRange.count * 3,
  );
  geometry.computeVertexNormals();
  let error = 0;
  for (let i = 0; i < generated.length; i++)
    error = Math.max(
      error,
      Math.abs(generated[i] - geometry.attributes.normal.array[i]),
    );
  expect(error).toBeLessThan(1e-6);
  mesh.dispose();
});

it("preserves sheet volume with fewer, broader pieces under blast pressure", () => {
  const face = crateFaces[0];
  const hit = new Vector3(0.06, -0.04, crateHalf);
  const blast = fractureSheet(face, hit, 0, "blast");
  const shot = fractureSheet(face, hit);
  expect(blast.pieces).toHaveLength(4);
  expect(shot.pieces.length).toBeGreaterThan(blast.pieces.length);
  expect(blast.pieces.reduce((n, p) => n + p.volume, 0)).toBeCloseTo(
    face.area * thickness,
    7,
  );
  expect(
    blast.pieces.reduce((n, p) => n + p.plan.count, 0),
  ).toBeLessThanOrEqual(3072);
});

it("recreates the same jagged cuts at a corner without degenerate physics bodies", () => {
  const cut = () => fractureSheet(crateFaces[1], new Vector3(0.38, 0.38, 0.38));
  const first = cut();
  const second = cut();
  expect(first.normal.x).toBeCloseTo(1);
  const mesh = new FractureMesh(new Texture());
  const vertices = (sheet: typeof first) => {
    mesh.fill(sheet);
    return mesh.geometry.attributes.position.array.slice(
      0,
      mesh.geometry.drawRange.count * 3,
    );
  };
  expect(vertices(first)).toEqual(vertices(second));
  mesh.dispose();
  for (const piece of first.pieces) {
    expect(Math.min(...piece.half.toArray())).toBeGreaterThan(0);
    if (piece.hull) expect(piece.hull.every(Number.isFinite)).toBe(true);
    else expect(piece.inset).toBeGreaterThan(0);
    expect(piece.volume).toBeGreaterThan(0);
  }
});

it("fits chip colliders inside their cracks and keeps full hulls on larger pieces", () => {
  let boxes = 0;
  let hulls = 0;
  for (const x of [-0.33, -0.11, 0, 0.14, 0.3]) {
    const hit = new Vector3(x, 0.09, crateHalf);
    for (const p of fractureSheet(crateFaces[0], hit).pieces) {
      if (p.hull) {
        hulls++;
        expect(p.hull.length).toBe(p.plan.sides.length * 6);
        continue;
      }
      boxes++;
      expect(p.volume / thickness).toBeLessThan(0.035);
      expect(p.inset).toBeGreaterThan(0);
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const corner = p.plan.center.clone();
          corner.x += sx * p.half.x * p.inset;
          corner.y += sy * p.half.y * p.inset;
          for (const { a, b } of p.plan.sides) {
            const side = b.clone().sub(a);
            expect(side.cross(corner.clone().sub(a))).toBeGreaterThanOrEqual(
              -1e-8,
            );
          }
        }
      }
    }
  }
  expect(boxes).toBeGreaterThan(0);
  expect(hulls).toBeGreaterThan(0);
});
