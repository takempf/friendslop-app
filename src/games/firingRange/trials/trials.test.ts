import {
  RANGE,
  RANGE_MODES,
  TARGETS,
  TARGET_RADIUS,
  WAVE_SIZE,
} from "@/constants/range";
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  accuracy,
  activeTrial,
  createTrial,
  currentTargets,
  isTrial,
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
      damage: 4,
    });
    expect(
      hitTarget(origin.clone().add(new Vector3(0, 0.25, 0)), direction, target),
    ).toMatchObject({ points: 5, damage: 2 });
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
        expect(hit(TARGET_RADIUS / 3 - 0.001)?.damage).toBe(4);
        expect(hit(TARGET_RADIUS / 3 + 0.001)?.damage).toBe(2);
        expect(hit((2 * TARGET_RADIUS) / 3 - 0.001)?.damage).toBe(2);
        expect(hit((2 * TARGET_RADIUS) / 3 + 0.001)?.damage).toBe(1);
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
    t = recordShot(t, [hitTarget(origin, direction, targetAt(0, t, 4))!], 4);
    expect(t.destroyed).toBe(1);
    expect(t.score).toBe(20);
    expect(targetAt(0, t, 4.1).visible).toBe(false);
    expect(targetAt(0, t, t.end - 0.01).visible).toBe(false);
    expect(targetAt(0, undefined, t.end).visible).toBe(true);
    t = recordShot(t, [], 5);
    expect(accuracy(t)).toBe(50);
  });
  it("credits each target once and ignores hits on a downed target", () => {
    const trial = createTrial(1, "A", "falcon9", 0, 0);
    const hit = hitTarget(origin, direction, targetAt(0, trial, 4))!;
    const first = recordShot(trial, [hit, hit], 4);
    expect(first).toMatchObject({
      shots: 1,
      hits: 1,
      score: 20,
      destroyed: 1,
    });
    expect(recordShot(first, [hit], 5)).toMatchObject({
      shots: 2,
      hits: 1,
      score: 20,
      damage: first.damage,
    });
  });
  it("only scores the current wave and freezes at the last impact", () => {
    const t = createTrial(1, "A", "falcon9", 0, 0);
    const hit = hitTarget(origin, direction, targetAt(0, t, 4))!;
    const missed = recordShot({ ...t, shots: 20 }, [{ ...hit, index: 5 }], 4);
    expect(missed.destroyed).toBe(0);
    expect(missed.damage[5]).toBe(0);
    expect(isTrial({ ...t, damage: [0] })).toBe(false);
    const invalid = { ...t, damage: [...t.damage] };
    invalid.damage[5] = 1;
    expect(isTrial(invalid)).toBe(false);
    const first = recordShot(
      missed,
      [...t.damage.keys()].map((index) => ({ ...hit, index })),
      5,
    );
    expect(first.status).toBe("active");
    expect(first.destroyed).toBe(5);
    expect(isTrial(first)).toBe(true);
    expect(currentTargets(first)).toEqual([5, 6, 7, 8, 9]);
    const clear = recordShot(
      first,
      currentTargets(first).map((index) => ({ ...hit, index })),
      6.125,
    );
    expect(clear).toMatchObject({
      status: "passed",
      elapsed: 3.125,
      bests: [3.125, null, null],
    });
    expect(isTrial(clear)).toBe(true);
    expect(recordShot(clear, [], 6.2)).toBe(clear);
    expect(finishTrial(first).status).toBe("failed");
  });
  it("uses the full width at increasing distances with distinct motion in each mode", () => {
    expect(RANGE_MODES.map((m) => m.targets.length)).toEqual([10, 20, 30]);
    expect(
      RANGE_MODES.map((m) => Math.max(...m.targets.map((t) => t.distance))),
    ).toEqual([30, 45, 90]);
    for (const [mode, course] of RANGE_MODES.entries()) {
      const trial = createTrial(1, "A", "dragon", mode, 0);
      for (let start = 0; start < course.targets.length; start += WAVE_SIZE) {
        const positions = course.targets
          .slice(start, start + WAVE_SIZE)
          .map((t) => t.x);
        expect(
          Math.max(...positions) - Math.min(...positions),
        ).toBeGreaterThanOrEqual(20);
      }
      for (const index of course.targets.keys()) {
        const points = Array.from(
          { length: 60 },
          (_, i) => targetAt(index, trial, 3 + i / 10).point,
        );
        const span = (axis: "x" | "y") =>
          Math.max(...points.map((p) => p[axis])) -
          Math.min(...points.map((p) => p[axis]));
        expect(span("x")).toBeCloseTo([0, 2.3, 4.1][mode], 1);
        expect(span("y")).toBeCloseTo(mode === 2 ? 1.4 : 0, 1);
        expect(
          points.every(
            (p) =>
              Math.abs(p.x - RANGE.x) + TARGET_RADIUS <
              RANGE.halfWidth - RANGE.pierInset,
          ),
        ).toBe(true);
      }
    }
  });
  it("animates harder targets deterministically for spectators", () => {
    const t = createTrial(1, "A", "dragon", 2, 0);
    expect(targetAt(2, t, 5)).toEqual(targetAt(2, { ...t }, 5));
    expect(targetAt(2, t, 6).point).not.toEqual(targetAt(2, t, 5).point);
  });
  it("resolves simultaneous starts independently of arrival order and releases departed/expired sessions", () => {
    const a = createTrial(10, "A", "dragon", 2, 0),
      b = createTrial(20, "B", "cmp150", 1, 0);
    expect(activeTrial([b, a], 2, new Set([10, 20]))?.owner).toBe(10);
    expect(activeTrial([a, b], 2, new Set([10, 20]))?.owner).toBe(10);
    expect(activeTrial([a, b], 2, new Set([20]))?.owner).toBe(20);
    expect(activeTrial([a, b], 200, new Set([10, 20]))).toBeUndefined();
  });
});
