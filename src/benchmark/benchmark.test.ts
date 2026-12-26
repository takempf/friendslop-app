import { PerspectiveCamera } from "three";
import { expect, it, vi } from "vitest";
import { Doc } from "yjs";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { HOOPS } from "@/constants/basketball";
import { shotValue } from "@/games/basketball/scoring";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { SHOT_SCOPE } from "@/gameplay/impacts/events";
import {
  advanceWeapon,
  reloadWeapon,
  freshWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";
import { Replay } from "./replay";
import { playback } from "./playback";
import { runUncapped } from "./uncapped";
import type { RootState } from "@react-three/fiber";
import { summarize, type Sample } from "./report";
import { budgetMs, route, scenes, warmupFrames } from "./route";

const warmup = scenes.length * warmupFrames;
const measured = Array.from(route()).filter((frame) => !frame.warmup);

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

it("counts GPU completion, warmup exclusion and different view costs in uncapped FPS", async () => {
  let time = 0;
  let spike = false;
  const clock = { elapsedTime: 9 };
  const advance = vi.fn((seconds: number) => {
    expect(seconds).toBeCloseTo(clock.elapsedTime + 1 / 120);
    clock.elapsedTime = seconds;
    time += spike ? 12 : 2;
  });
  const readPixels = vi.fn(() => {
    // The second measured view stalls on the GPU.
    time += readPixels.mock.calls.length === scenes.length + 2 ? 24 : 4;
  });
  const state = {
    camera: new PerspectiveCamera(),
    clock,
    gl: {
      getContext: () => ({
        flush: vi.fn(),
        readPixels,
        isContextLost: () => false,
        getError: () => 0,
        NO_ERROR: 0,
      }),
      info: { reset: vi.fn(), render: { calls: 1, triangles: 100 } },
    },
    advance,
  } as unknown as RootState;
  const now = vi.spyOn(performance, "now").mockImplementation(() => time);
  try {
    const { total, segments } = await runUncapped(
      state,
      (_, frame) => {
        spike = frame.shot === "timber" && frame.progress === 0;
      },
      {
        frames: 2,
      },
    );
    expect(advance).toHaveBeenCalledTimes(measured.length + warmup);
    expect(readPixels).toHaveBeenCalledTimes(scenes.length * 2);
    const elapsed = measured.length * 2 + scenes.length * 4 + 20 + 10;
    expect(segments.map((s) => s.elapsedMs)).toEqual(
      scenes.map(
        (shot, i) =>
          measured.filter((f) => f.shot === shot).length * 2 +
          (i === 1 ? 24 : 4) +
          (shot === "timber" ? 10 : 0),
      ),
    );
    expect(total.frames).toBe(measured.length);
    expect(total.elapsedMs).toBe(elapsed);
    expect(total.fps).toBeCloseTo((1000 * measured.length) / elapsed);
    expect(total.meanMs).toBeCloseTo(elapsed / measured.length);
    expect(total.headroomMs).toBeCloseTo(budgetMs - total.meanMs);
    expect(total.submitMs.p95).toBe(2);
    expect(total.submitMs.max).toBe(12);
    expect(total.submitOverBudget).toBe(1);
    expect(segments.find((s) => s.shot === "timber")?.submitOverBudget).toBe(1);
  } finally {
    now.mockRestore();
  }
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
  const step = playback(state, vi.fn(), { frames: 1 });

  for (let i = 0; i < warmup; ++i) expect(step(i * 100)).toBeUndefined();
  let now = warmup * 100;
  const intervals = measured.map((f, i) => (f.last ? 17 : 8 + (i % 3)));
  for (const interval of intervals) {
    expect(step(now)).toBeUndefined();
    now += interval;
  }
  const result = step(now)!;
  expect(result.samples.map((s) => s.shot)).toEqual(
    measured.map((f) => f.shot),
  );
  expect(result.samples.map((s) => s.frameMs)).toEqual(intervals);
  expect(result.samples.map((s) => s.draws)).toEqual(
    measured.map((_, i) => warmup + i + 1),
  );
  expect(result.segments.every((s) => s.longFrames === 1)).toBe(true);
  expect(result.total.frames).toBe(measured.length);
  expect(reset).toHaveBeenCalledTimes(warmup + measured.length);
  expect(advance).toHaveBeenLastCalledWith(measured.at(-1)!.seconds, false);
});

it("uses the display refresh target without changing simulation ticks", () => {
  const render = { calls: 1, frame: 0, lines: 0, points: 0, triangles: 1 };
  let seconds = 0;
  const step = playback(
    {
      camera: new PerspectiveCamera(),
      gl: { info: { render, reset() {} } },
      advance: (time) => {
        seconds = time;
      },
    },
    () => {},
    { frames: 1, graphics: { frameLimit: 0, targetFps: 0 } },
  );
  const count = warmup + measured.length;
  for (let i = 0; i < count; i++) step(i * 10);
  const result = step(count * 10)!;
  expect(result.budgetMs).toBe(10);
  expect(result.longFrameMs).toBe(15);
  expect(result.total.fps).toBe(100);
  expect(seconds).toBeCloseTo(count / 120);
});

it("delivers each action once on the 60 Hz game clock and never during warmup", () => {
  const replay = new Replay();
  const camera = new PerspectiveCamera();
  const pick = vi.fn(() => ({ id: 4 }));
  replay.props.current = { pick, part: vi.fn() } as unknown as NonNullable<
    typeof replay.props.current
  >;
  const shots: Record<string, number> = {};
  const throws: number[] = [];
  const shotValues: number[] = [];
  let charged = 0;
  let nextTick = 1 / 60;
  for (const frame of route(1)) {
    replay.prepare(camera, frame);
    if (frame.seconds < nextTick) continue;
    nextTick += 1 / 60;
    const command = replay.command(camera, -1);
    for (const edge of command.transitions) {
      expect(frame.warmup).toBe(false);
      if (edge.action === "chargeThrow") {
        if (edge.down) charged = command.tick;
        else {
          throws.push(command.tick - charged);
          const { x, z } = camera.position;
          shotValues.push(shotValue(HOOPS[1], x, z));
        }
      }
      if (edge.action === "fire" && edge.down)
        shots[frame.shot] = (shots[frame.shot] ?? 0) + 1;
    }
  }
  expect(measured).toHaveLength(12960);
  expect(pick).toHaveBeenCalledOnce();
  expect(throws).toEqual([50, 50, 67]);
  expect(shotValues).toEqual([2, 2, 3]);
  expect(shots).toEqual({
    range: 15, // Three pairs of four edge hits and one bullseye.
    load: 4,
    flotation: 1,
    timber: 2,
    impact: 1,
    articulation: 1,
    pachinko: 7,
    blast: 2,
    concrete: 1,
    glass: 1,
    obsidian: 1,
    wood: 1,
    edge: 1,
  });
  // Inputs alone cannot certify a pass without simulation evidence.
  expect(() => replay.verify()).toThrow(
    /missed.*madeTwo.*madeThree.*targets.*barrels/,
  );
});

it.each([
  { first: 2, last: 3, madeTwo: true, madeThree: true },
  { first: 3, last: 2, madeTwo: false, madeThree: false },
  { first: 2, last: 2, madeTwo: true, madeThree: false },
])(
  "checks the order of baskets scoring $first then $last",
  ({ first, last, madeTwo, madeThree }) => {
    const replay = new Replay();
    replay.props.current = { parts: [] } as unknown as NonNullable<
      typeof replay.props.current
    >;
    const doc = new Doc();
    const world = new SharedWorld(doc);
    const round = world.epoch("scores");
    const camera = new PerspectiveCamera();
    for (const frame of measured) {
      if (frame.shot !== "court") continue;
      replay.prepare(camera, frame);
      if (frame.time === 6) world.award(round, "first", 1, first);
      if (frame.time === 11) world.award(round, "last", 1, last);
      replay.observe(world, 1);
    }
    doc.destroy();
    expect(replay.results).toMatchObject({ madeTwo, madeThree });
  },
);

it("fires two complete automatic magazines and reloads for the pendulum", () => {
  const replay = new Replay();
  const camera = new PerspectiveCamera();
  const doc = new Doc();
  const world = new SharedWorld(doc);
  const stop = replay.watchShots(world, 1);
  const state = freshWeapon("dragon");
  const reloads: number[] = [];
  const bursts: number[][] = [];
  let nextTick = PHYSICS_STEP;
  for (const frame of route()) {
    // Station changes can land between physics ticks.
    replay.prepare(camera, frame);
    if (frame.seconds < nextTick) continue;
    nextTick += PHYSICS_STEP;
    if (frame.warmup || !["load", "timber", "impact"].includes(frame.shot))
      continue;
    const command = replay.command(camera, -1);
    const pressed = command.transitions.some(
      (edge) => edge.action === "fire" && edge.down,
    );
    if (command.transitions.some((edge) => edge.action === "reload")) {
      reloads.push(state.ammo);
      reloadWeapon(state, "dragon", frame.seconds);
    }
    if (frame.shot === "timber" && pressed) bursts.push([]);
    if (
      advanceWeapon(
        state,
        "dragon",
        frame.seconds,
        pressed || command.frame.buttons.fire,
        pressed,
      )
    ) {
      world.emit(SHOT_SCOPE, { owner: 1, weapon: "dragon" });
      if (frame.shot === "timber") bursts.at(-1)!.push(command.tick);
    }
  }
  stop();
  doc.destroy();
  expect(reloads).toEqual([26, 0, 0]);
  expect(bursts).toHaveLength(2);
  for (const ticks of bursts) {
    expect(ticks).toHaveLength(WEAPONS.dragon.magazine);
    expect(ticks.every((tick, i) => tick === ticks[0] + i * 6)).toBe(true);
  }
  expect(replay.results).toMatchObject({ boxRounds: 30, plankRounds: 30 });
  expect(state.ammo).toBe(29);
  expect(() => replay.verify()).toThrow(/broken panels.*broken planks/);
});
