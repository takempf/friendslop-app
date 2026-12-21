// @vitest-environment happy-dom
import { PerspectiveCamera } from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { createEmptyFrame } from "@/engine/input/actions";
import { KeyboardMouseSource } from "@/engine/input/sources/KeyboardMouseSource";
import { FrameTrace, summarizeTiming, traceCapacity } from "./frameTrace";
import { InputTimeline } from "./player/InputTimeline";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";

it("counts frozen travel only while the last physics step implies horizontal motion", () => {
  const trace = new FrameTrace();
  const camera = new PerspectiveCamera();
  const start = camera.position.clone();
  const end = start.clone().set(0.06, 0, 0.08);
  trace.finish(0, 0, 0, camera);
  let time = 0;
  function render(steps = 0) {
    trace.frame.steps = steps;
    trace.frame.frameMs = (1000 * PHYSICS_STEP) / 3;
    time += trace.frame.frameMs;
    trace.finish(time, time, time, camera);
  }
  trace.bodyStep(start, end);
  render(1);
  camera.position.lerp(end, 1 / 3);
  render();
  camera.position.y -= 0.05; // A crouch during a horizontal freeze.
  render();
  trace.bodyStep(end, end); // Blocked by a wall.
  render(1);
  trace.frame.moving = true;
  render();
  trace.bodyStep(null, start); // Teleport without a valid pose pair.
  render(1);
  render();
  const frames = trace.frames();
  expect(frames[0].expectedXZCm).toBeNull();
  expect(frames[1].expectedXZCm).toBeCloseTo(10 / 3);
  expect(frames[1].cameraXZCm).toBeCloseTo(10 / 3);
  expect(frames[2].cameraCm).toBeCloseTo(5);
  expect(frames[2].cameraXZCm).toBe(0);
  expect(frames.at(-1)!.expectedXZCm).toBeNull();
  expect(summarizeTiming(frames)).toMatchObject({
    betweenTickFrames: 2,
    frozenBetweenTicks: 1,
  });
});

it("separates an even animation clock from uneven game frames at the same 120 FPS", () => {
  const camera = new PerspectiveCamera();
  const trace = new FrameTrace();
  trace.frame.frameMs = 4000;
  trace.finish(0, 0, 3000, camera);
  for (let i = 1; i <= 120; i++) {
    const ms = 1000 / 120 + (i % 2 ? -2 : 2);
    trace.frame.frameMs = ms;
    camera.position.x += 0.005 * ms;
    camera.rotation.y += Math.PI / 180;
    trace.targetingEye.copy(camera.position);
    if (!(i % 2)) trace.targetingEye.x -= 0.02;
    trace.finish((i * 1000) / 120, 0, 3, camera);
  }
  const stats = summarizeTiming(trace.frames());
  expect(stats.frames).toBe(120);
  expect(stats.fps).toBeCloseTo(120);
  expect(stats.rafMs!.max).toBeCloseTo(8.333);
  expect(stats.frameMs!.p50).toBeCloseTo(6.333);
  expect(stats.frameMs!.p99).toBeCloseTo(10.333);
  expect(stats.frameChangeMs!.p95).toBeCloseTo(4);
  expect(stats.submitMs!.max).toBe(3);
  expect(stats.cameraCm!.p50).toBeCloseTo(3.167);
  expect(stats.cameraCm!.p95).toBeCloseTo(5.167);
  expect(stats.turnDeg!.p99).toBeCloseTo(1);
  expect(stats.targetGapCm!.p95).toBeCloseTo(2);
  expect(stats.newestMouseMs).toBeNull();
});

it("keeps a bounded chronological history, including real hitches", () => {
  const trace = new FrameTrace();
  const camera = new PerspectiveCamera();
  trace.finish(0, 0, 0, camera);
  for (let i = 1; i <= traceCapacity + 7; i++) {
    trace.frame.frameMs = i === traceCapacity ? 700 : 12.5;
    trace.finish(i * 10, 0, i, camera);
  }
  const frames = trace.frames();
  expect(frames).toHaveLength(traceCapacity);
  expect(frames[0].submitMs).toBe(8);
  expect(trace.frames(2)).toEqual(frames.slice(-2));
  expect(summarizeTiming(frames)).toMatchObject({
    longFrames: 1,
    frameMs: { max: 700 },
  });
});

it("counts delivered, filtered and batched events without changing mouse look", () => {
  const trace = new FrameTrace();
  const camera = new PerspectiveCamera();
  trace.finish(0, 0, 0, camera);
  let now = 0;
  const source = new KeyboardMouseSource({
    observeMouse: (event, accepted) => trace.mouse(event, accepted, now),
  });
  const disconnect = source.connect();
  Object.defineProperty(document, "pointerLockElement", {
    value: document.body,
    configurable: true,
  });
  onTestFinished(() => {
    disconnect();
    Object.defineProperty(document, "pointerLockElement", { value: null });
  });
  function move(timeStamp: number, dispatch: number, movementX: number) {
    now = dispatch;
    const e = new MouseEvent("mousemove");
    Object.defineProperties(e, {
      timeStamp: { value: timeStamp },
      movementX: { value: movementX },
    });
    document.dispatchEvent(e);
  }
  function render(t: number, locked = true) {
    const input = createEmptyFrame();
    source.sample(input);
    trace.sample(input, locked ? "unadjusted" : "unlocked", t);
    trace.finish(t, t - 0.25, t + 1, camera);
  }
  move(1, 1, 100); // first move after lock
  move(2, 2, 450); // outlier
  move(3, 4, 0);
  move(5, 7, 4);
  move(7, 7, -1);
  render(8);
  render(16);
  render(24, false);
  move(25, 28, 3);
  render(32);
  const frames = trace.frames();
  expect(frames[0]).toMatchObject({
    filtered: 2,
    zeroDeltas: 1,
    mouseX: 3,
    mouseEvents: 5,
    maxEventGapMs: 2,
    maxDispatchGapMs: 3,
    maxDispatchDelayMs: 2,
    newestMouseMs: 1,
    newestToSubmitMs: 2,
    oldestMouseMs: 3,
    lookYaw: expect.closeTo(-0.006, 5),
  });
  expect(frames[1]).toMatchObject({
    mouseEvents: 0,
    newestMouseMs: null,
    newestToSubmitMs: null,
    mouseX: 0,
  });
  expect(frames[3].maxDispatchGapMs).toBeNull();
  expect(summarizeTiming(frames)).toMatchObject({
    mouseEvents: 6,
    lockedFrames: 3,
    noMouseFrames: 1,
    multiMouseFrames: 1,
    newestMouseMs: { max: 7 },
    oldestMouseMs: { p50: 3 },
  });
});

it("measures actual input consumption separately from the simulation deadline", () => {
  const trace = new FrameTrace();
  const clock = vi.spyOn(performance, "now").mockReturnValue(25);
  onTestFinished(() => clock.mockRestore());
  const timeline = new InputTimeline(0);
  timeline.sample(
    21,
    createEmptyFrame(),
    [
      { action: "fire", down: true, time: 11 },
      { action: "fire", down: false, time: 20 },
    ],
    0.021,
    [{ moveX: 1, moveY: 0, time: 5 }],
  );
  timeline.consume(trace);
  expect(trace.frame.edges).toEqual([
    {
      kind: "movement",
      toTickMs: 20,
      toDeadlineMs: expect.closeTo(1000 / 60 - 5),
    },
    {
      kind: "button",
      toTickMs: 14,
      toDeadlineMs: expect.closeTo(1000 / 60 - 11),
    },
  ]);
  timeline.cancel();
  timeline.consume(trace);
  expect(trace.frame.steps).toBe(2);
  expect(trace.frame.edges).toHaveLength(2);
});
