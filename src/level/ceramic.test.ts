import { expect, it } from "vitest";
import { Vector2 } from "three";
import { TARGET_RADIUS } from "@/constants/range";
import { fracture } from "./ceramic";
import { randomStream } from "./geometry";

it("meets at the strike and partitions the disc into small local chips and larger outer pieces", () => {
  const hit = new Vector2(0.39, -0.18);
  const cells = fracture(TARGET_RADIUS, hit, randomStream(24));
  const local = cells.filter((cell) =>
    cell.polygon.some((p) => p.distanceTo(hit) < 1e-7),
  );
  expect(local).toHaveLength(3);
  const area = cells.reduce((total, cell) => total + cell.area, 0);
  expect(Math.max(...local.map((c) => c.area))).toBeLessThan(
    area / cells.length,
  );
  expect(area).toBeCloseTo(Math.PI * TARGET_RADIUS ** 2, 2);
});

it("produces finite, nondegenerate shards even on the rim", () => {
  for (let i = 0; i < 24; i++) {
    const hit = new Vector2(Math.cos(i), Math.sin(i)).multiplyScalar(
      TARGET_RADIUS,
    );
    const cells = fracture(TARGET_RADIUS, hit, randomStream(i));
    expect(cells.reduce((total, cell) => total + cell.area, 0)).toBeCloseTo(
      Math.PI * TARGET_RADIUS ** 2,
      2,
    );
    for (const cell of cells) {
      expect(cell.center.length()).toBeLessThan(TARGET_RADIUS);
      expect(cell.area).toBeGreaterThan(0);
    }
  }
});
