import { PerspectiveCamera } from "three";
import { expect, it, vi } from "vitest";
import { playback } from "./playback";
import { summarize, type Sample } from "./report";
import { budgetMs, route, scenes } from "./route";

const sample = (frameMs: number): Sample => ({
  shot: "court",
  frameMs,
  submitMs: 1,
  gpuMs: null,
  draws: 90,
  triangles: 100000,
});

it("reports nearest-rank tail times and throughput over the entire run", () => {
  const samples = Array.from({ length: 100 }, (_, i) => sample(100 - i));
  samples[0].gpuMs = 10;
  const stats = summarize(samples);
  expect(stats.frameMs).toEqual({ p50: 50, p95: 95, p99: 99, max: 100 });
  expect(stats.fps).toBeCloseTo(1000 / 50.5);
  expect(stats.gpuMs?.p50).toEqual(10);
  expect(samples[0].frameMs).toBe(100);
  const thresholds = summarize([budgetMs, 9, 12.5, 16, 17].map(sample));
  expect(thresholds.overBudget).toBe(4);
  expect(thresholds.longFrames).toBe(2);
  expect(thresholds.overDoubleBudget).toBe(1);
  expect(thresholds.gpuMs).toBeNull();
});

it("rejects empty routes and invalid intervals", () => {
  for (const count of [0, -1, NaN, 0.1])
    expect(() => route(count).next()).toThrow();
  expect(() => summarize([])).toThrow();
  for (const ms of [0, -1, NaN, Infinity])
    expect(() => summarize([sample(ms)])).toThrow();
});

it("warms all views, associates each refresh with the previous draw and closes the final sample", () => {
  const camera = new PerspectiveCamera();
  const render = { calls: 0, frame: 0, lines: 0, points: 0, triangles: 10000 };
  const reset = vi.fn(() => {
    render.calls = 0;
  });
  const advance = vi.fn(() => {
    render.calls += ++render.frame;
  });
  const state = { camera, gl: { info: { render, reset } }, advance };
  const step = playback(state, vi.fn(), 1);
  const warmup = scenes.length * 24;
  for (let i = 0; i < warmup; ++i) expect(step(i * 100)).toBeUndefined();
  let now = warmup * 100;
  for (const interval of [8, 10, 12, 17]) {
    expect(step(now)).toBeUndefined();
    now += interval;
  }
  const result = step(now)!;
  expect(result.samples.map((s) => s.shot)).toEqual(scenes);
  expect(result.samples.map((s) => s.frameMs)).toEqual([8, 10, 12, 17]);
  expect(result.samples.map((s) => s.draws)).toEqual([97, 98, 99, 100]);
  expect(result.segments[3].longFrames).toBe(1);
  expect(result.total.frames).toBe(4);
  expect(reset).toHaveBeenCalledTimes(100);
  expect(advance).toHaveBeenLastCalledWith(100 / 120, false);
});
