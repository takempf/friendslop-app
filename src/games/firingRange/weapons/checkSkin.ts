import { Vector3, type BufferGeometry } from "three";
import { expect } from "vitest";

// The draw batch duplicates vertices for hard edges and different finishes.
// Every geometric edge should still have two oppositely wound neighbours.
export function checkSkin(g: BufferGeometry) {
  const { position, normal } = (g.index ? g.toNonIndexed() : g).attributes;
  const edges = new Map<string, number>();
  const key = (v: Vector3) =>
    v
      .toArray()
      .map((n) => Math.round(n * 1e7))
      .join(",");
  let minArea = Infinity,
    minNormal = Infinity;
  for (let i = 0; i < position.count; i += 3) {
    const p = [0, 1, 2].map((j) =>
      new Vector3().fromBufferAttribute(position, i + j),
    );
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    minArea = Math.min(minArea, n.length());
    n.normalize();
    for (let j = 0; j < 3; j++) {
      const v = new Vector3().fromBufferAttribute(normal, i + j);
      minNormal = Math.min(minNormal, n.dot(v));
      const edge = key(p[j]) + " -> " + key(p[(j + 1) % 3]);
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  expect(minArea).toBeGreaterThan(1e-12);
  const unmatched = [...edges].filter(
    ([e, count]) =>
      count !== 1 || !edges.has(e.split(" -> ").reverse().join(" -> ")),
  );
  expect(unmatched.slice(0, 6)).toEqual([]);
  expect(minNormal).toBeGreaterThan(0);
}
