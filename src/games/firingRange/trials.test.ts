import { RANGE, TARGETS, TARGET_RADIUS } from "@/constants/range";
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  accuracy,
  activeTrial,
  createTrial,
  finishTrial,
  hitTarget,
  recordShot,
  targetAt,
} from "./trials";
const origin = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 2),
  direction = new Vector3(0, 0, -1);
describe("range targets and scoring", () => {
  it("scores actual bullseye/ring impacts, misses, walls, and backfaces", () => {
    const target = targetAt(0, undefined, 0);
    expect(hitTarget(origin, direction, target)).toMatchObject({
      points: 20,
      damage: 2,
    });
    expect(
      hitTarget(origin.clone().add(new Vector3(0, 0.25, 0)), direction, target),
    ).toMatchObject({ points: 5, damage: 1 });
    expect(
      hitTarget(origin.clone().add(new Vector3(0, 2, 0)), direction, target),
    ).toBeNull();
    expect(hitTarget(origin, direction, target, 4)).toBeNull();
    expect(
      hitTarget(origin, direction, { ...target, angle: Math.PI }),
    ).toBeNull();
    expect(
      hitTarget(origin, direction, { ...target, angle: Math.PI / 2 }),
    ).toBeNull();
  });
  it("uses a circular boundary at every bearing, including during rotation", () => {
    for (const angle of [0, 0.83]) {
      const target = { ...targetAt(0, undefined, 0), angle };
      for (let i = 0; i < 12; i++) {
        const phi = (i * Math.PI) / 6;
        const edge = new Vector3(
          Math.cos(phi) * Math.cos(angle),
          Math.sin(phi),
          0,
        );
        const hit = (r: number) =>
          hitTarget(origin.clone().addScaledVector(edge, r), direction, target);
        expect(hit(TARGET_RADIUS * 0.2 - 0.001)?.damage).toBe(2);
        expect(hit(TARGET_RADIUS * 0.2 + 0.001)?.damage).toBe(1);
        expect(hit(TARGET_RADIUS - 0.001)?.points).toBe(1);
        expect(hit(TARGET_RADIUS + 0.001)).toBeNull();
      }
    }
  });
  it("rejects shots during countdown, after the deadline, and after completion", () => {
    const t = createTrial(1, "A", "falcon9", 0, 0);
    expect(recordShot(t, [], 2)).toBe(t);
    expect(recordShot(t, [], t.end)).toBe(t);
    const done = finishTrial(t);
    expect(recordShot(done, [], 4)).toBe(done);
  });
  it("counts misses and keeps a destroyed target down for the entire trial", () => {
    let t = createTrial(1, "A", "falcon9", 0, 0);
    for (let i = 0; i < 2; i++)
      t = recordShot(t, [hitTarget(origin, direction, targetAt(0, t, 4))!], 4);
    expect(t.destroyed).toBe(1);
    expect(t.score).toBe(40);
    expect(targetAt(0, t, 4.1).visible).toBe(false);
    expect(targetAt(0, t, t.end - 0.01).visible).toBe(false);
    expect(targetAt(0, undefined, t.end).visible).toBe(true);
    t = recordShot(t, [], 5);
    expect(accuracy(t)).toBeCloseTo(200 / 3);
  });
  it("credits each target once and ignores hits on a downed target", () => {
    const trial = createTrial(1, "A", "falcon9", 0, 0);
    const hit = hitTarget(origin, direction, targetAt(0, trial, 4))!;
    const first = recordShot(trial, [hit, hit], 4);
    expect(first).toMatchObject({
      shots: 1,
      hits: 1,
      score: 20,
      damage: [2, 0, 0, 0, 0, 0],
    });
    const down = { ...first, damage: [4, 0, 0, 0, 0, 0] };
    expect(recordShot(down, [hit], 5)).toMatchObject({
      shots: 2,
      hits: 1,
      score: 20,
      damage: down.damage,
    });
  });
  it("finishes at the final impact regardless of accuracy, and ignores off-lane hits", () => {
    const t = createTrial(1, "A", "falcon9", 0, 0);
    const hit = hitTarget(origin, direction, targetAt(0, t, 4))!;
    const missed = recordShot({ ...t, shots: 20 }, [{ ...hit, index: 1 }], 4);
    expect(missed.destroyed).toBe(0);
    expect(missed.damage[1]).toBe(0);
    const first = recordShot(missed, [{ ...hit, damage: 4, points: 1 }], 5);
    expect(first.status).toBe("active");
    const clear = recordShot(
      first,
      [{ ...hit, index: 3, damage: 4, points: 1 }],
      6.125,
    );
    expect(clear).toMatchObject({
      status: "passed",
      elapsed: 3.125,
      bests: [3.125, null, null],
    });
    expect(recordShot(clear, [], 6.2)).toBe(clear);
    expect(finishTrial(first).status).toBe("failed");
  });
  it("animates harder targets deterministically for spectators", () => {
    const t = createTrial(1, "A", "dragon", 2, 0);
    expect(targetAt(2, t, 5)).toEqual(targetAt(2, { ...t }, 5));
    expect(targetAt(2, t, 6).point).not.toEqual(targetAt(2, t, 5).point);
  });
  it("resolves simultaneous starts independently of arrival order and releases departed/expired sessions", () => {
    const a = createTrial(10, "A", "dragon", 2, 0),
      b = createTrial(20, "B", "cmp150", 2, 0);
    expect(activeTrial([b, a], 2, new Set([10, 20]), 2)?.owner).toBe(10);
    expect(activeTrial([a, b], 2, new Set([10, 20]), 2)?.owner).toBe(10);
    expect(activeTrial([a, b], 2, new Set([20]), 2)?.owner).toBe(20);
    expect(activeTrial([a, b], 100, new Set([10, 20]), 2)).toBeUndefined();
  });
});
