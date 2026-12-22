import { gameConfig } from "@/config";
import { expect, it, onTestFinished } from "vitest";
import { Quaternion, Vector2, Vector3 } from "three";
import { TARGET_RADIUS } from "@/constants/range";
import { ceramicDisc, fracture } from "./ceramic";
import { CeramicParticles } from "./ceramicParticles";
import { randomStream } from "@/world/summit/architecture/geometry";

it("rounds both rims while keeping the painted face aligned with impact coordinates", () => {
  const disc = ceramicDisc(TARGET_RADIUS, 0.05);
  onTestFinished(() => disc.dispose());
  disc.computeBoundingBox();
  expect(disc.boundingBox!.min.z).toBeCloseTo(-0.05);
  expect(disc.boundingBox!.max.z).toBeCloseTo(0);
  const { position, normal, uv } = disc.attributes;
  const slopes = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    if (Math.abs(z) < 1e-6) {
      expect(uv.getX(i)).toBeCloseTo(
        0.25 + position.getX(i) / (4 * TARGET_RADIUS),
      );
      expect(uv.getY(i)).toBeCloseTo(
        0.5 + position.getY(i) / (2 * TARGET_RADIUS),
      );
    } else if (z > -0.04999) {
      slopes.add(Math.round(normal.getZ(i) * 10));
    }
  }
  expect([...slopes].filter((n) => n > 0).length).toBeGreaterThan(1);
  expect([...slopes].filter((n) => n < 0).length).toBeGreaterThan(1);
});

it("reflects powder in a narrow cone off a rotated ceramic plate", () => {
  const particles = new CeramicParticles();
  onTestFinished(() => particles.dispose());
  const turn = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    Math.PI / 4,
  );
  particles.emit(
    new Vector3(),
    turn,
    randomStream(7),
    false,
    new Vector3(0, 0, -1),
  );
  particles.step(0.04);
  particles.draw();
  const { attributes, drawRange } = particles.dust.geometry;
  expect(drawRange.count).toBeGreaterThan(0);
  for (let i = 0; i < drawRange.count; i++) {
    const travel = new Vector3().fromBufferAttribute(attributes.position, i);
    expect(travel.normalize().x).toBeGreaterThan(0.99);
  }
});

it("meets at the strike and partitions the disc into small local chips and larger outer pieces", () => {
  const hit = new Vector2(0.39, -0.18);
  const cells = fracture(TARGET_RADIUS, hit, randomStream(24));
  const local = cells.filter((cell) =>
    cell.polygon.some((p) => p.distanceTo(hit) < 1e-7),
  );
  expect(local).toHaveLength(3);
  expect(cells.filter((cell) => cell.atHit)).toEqual(local);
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
    expect(cells.some((cell) => cell.atHit)).toBe(true);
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

it("scales ceramic dust without moving the shared fracture random stream", () => {
  const saved = gameConfig.effects;
  onTestFinished(() => {
    gameConfig.effects = saved;
  });
  const results = (["off", "low", "medium", "high"] as const).map((setting) => {
    gameConfig.effects = setting;
    const particles = new CeramicParticles();
    const random = randomStream(20);
    particles.emit(new Vector3(0, 2, 0), new Quaternion(), random, true);
    particles.draw();
    const count =
      (particles.dust.visible ? particles.dust.geometry.drawRange.count : 0) +
      particles.flakes.count;
    particles.dispose();
    return { count, next: random() };
  });
  expect(results.map((r) => r.count)).toEqual([0, 12, 26, 40]);
  expect(new Set(results.map((r) => r.next)).size).toBe(1);
});
