import { expect, it } from "vitest";
import { FramePacer, AdaptiveResolution, effectiveTarget } from "./pacing";

it("paces 15, 30 and 60 FPS on 60, 120 and 144 Hz displays without drift or catch-up bursts", () => {
  for (const display of [60, 120, 144])
    for (const limit of [15, 30, 60]) {
      const pacer = new FramePacer();
      let frames = 0;
      for (let n = 0; n < display * 10; n++)
        if (pacer.due((n * 1000) / display, limit)) frames++;
      expect(frames).toBe(limit * 10);
      expect(pacer.due(30000, limit)).toBe(true);
      expect(pacer.due(30001, limit)).toBe(false);
      expect(pacer.due(30002, 0)).toBe(true);
    }
  expect(effectiveTarget(120, 30, 60)).toBe(30);
  expect(effectiveTarget(120, 0, 60)).toBe(60);
  expect(effectiveTarget(0, 0, 144)).toBe(144);
});

function simulate(height = 1080) {
  const control = new AdaptiveResolution();
  return (ms: number, frames: number) => {
    for (let i = 0; i < frames; i++)
      height = control.sample(ms, height, 480, 1080, 60);
    return height;
  };
}
it("ignores a single hitch and restores detail when scaling doesn't improve delivery", () => {
  const run = simulate();
  run(16, 80);
  run(150, 1);
  expect(run(16, 80)).toBe(1080);
  expect(run(25, 80)).toBeLessThan(1080);
  expect(run(25, 65)).toBe(1080);
  expect(run(25, 200)).toBe(1080);
});
it("respects bounds, reduces after sustained misses and increases more slowly", () => {
  const run = simulate(512);
  expect(run(25, 75)).toBe(480);
  expect(run(16, 180)).toBe(480);
  expect(run(16, 220)).toBeGreaterThan(480);
  expect(run(16, 6000)).toBe(1080);
});
