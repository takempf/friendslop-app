import { Vector3, type Camera } from "three";
import type { InputFrame } from "@/engine/input/actions";
import type { PointerLockMode } from "@/engine/input/usePointerLock";
import {
  distribution,
  longFrameMs as defaultThreshold,
} from "@/utils/frameTiming";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";

// Keep 15 seconds at 120 Hz. A new Play starts with an empty history.
export const traceCapacity = 1800;

type EdgeTiming = {
  kind: "movement" | "button";
  toTickMs: number;
  toDeadlineMs: number;
};

class FrameSample {
  sceneHeight?: number;
  frameMs = 0;
  rafMs = 0;
  submitMs = 0;
  physicsMs = 0;
  steps = 0;
  cameraCm = 0;
  cameraXZCm = 0;
  expectedXZCm: number | null = null;
  turnDeg = 0;
  targetGapCm = 0;
  moving = false;
  lookYaw = 0;
  lookPitch = 0;
  lockMode: PointerLockMode = "unlocked";
  mouseEvents = 0;
  filtered = 0;
  zeroDeltas = 0;
  mouseX = 0;
  mouseY = 0;
  maxEventGapMs: number | null = null;
  maxDispatchGapMs: number | null = null;
  maxDispatchDelayMs: number | null = null;
  oldestMouseMs: number | null = null;
  newestMouseMs: number | null = null;
  newestToSubmitMs: number | null = null;
  edges?: EdgeTiming[];
}

/** One row spans the input drained by a render frame, all of its fixed
 * steps and its final camera. No event listeners or render loop of its own. */
export class FrameTrace {
  frame = new FrameSample();
  readonly targetingEye = new Vector3();
  private readonly previousEye = new Vector3();
  private readonly previousForward = new Vector3();
  private readonly forward = new Vector3();
  private previousRaf?: number;
  private tickXZCm: number | null = null;
  private previousEvent?: number;
  private previousDispatch?: number;
  private oldest?: number;
  private newest?: number;
  private readonly history: FrameSample[] = [];
  private count = 0;

  mouse(event: MouseEvent, accepted: boolean, now: number) {
    const f = this.frame;
    f.mouseEvents++;
    if (this.previousDispatch !== undefined)
      f.maxDispatchGapMs = Math.max(
        f.maxDispatchGapMs ?? 0,
        now - this.previousDispatch,
      );
    this.previousDispatch = now;
    const time = event.timeStamp;
    const valid = Number.isFinite(time) && time >= 0 && time <= now;
    if (valid) {
      f.maxDispatchDelayMs = Math.max(f.maxDispatchDelayMs ?? 0, now - time);
      if (this.previousEvent !== undefined && time >= this.previousEvent)
        f.maxEventGapMs = Math.max(
          f.maxEventGapMs ?? 0,
          time - this.previousEvent,
        );
      this.previousEvent = time;
    }
    if (!accepted) {
      f.filtered++;
      return;
    }
    if (!event.movementX && !event.movementY) {
      f.zeroDeltas++;
      return;
    }
    f.mouseX += event.movementX || 0;
    f.mouseY += event.movementY || 0;
    if (valid) {
      this.oldest = Math.min(this.oldest ?? time, time);
      this.newest = Math.max(this.newest ?? time, time);
    }
  }

  sample(input: Readonly<InputFrame>, mode: PointerLockMode, now: number) {
    const f = this.frame;
    f.lockMode = mode;
    f.moving = Boolean(input.moveX || input.moveY);
    f.lookYaw = input.lookYaw;
    f.lookPitch = input.lookPitch;
    if (this.oldest !== undefined && this.newest !== undefined) {
      f.oldestMouseMs = now - this.oldest;
      f.newestMouseMs = now - this.newest;
    }
    if (mode === "unlocked")
      this.previousDispatch = this.previousEvent = undefined;
  }

  edge(kind: EdgeTiming["kind"], time: number, deadline: number, now: number) {
    if (!Number.isFinite(time) || time < 0 || time > now) return;
    (this.frame.edges ??= []).push({
      kind,
      toTickMs: now - time,
      toDeadlineMs: deadline - time,
    });
  }

  // The last pair of completed poses defines the slope of any following
  // zero-step frames. Measure it independently of the camera's position.
  bodyStep(start: Vector3 | null, end: Vector3) {
    this.tickXZCm = start
      ? 100 * Math.hypot(end.x - start.x, end.z - start.z)
      : null;
  }

  finish(raf: number, start: number, submitted: number, camera: Camera) {
    const f = this.frame;
    this.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    // The first interval can include a menu, loading or a background tab.
    if (this.previousRaf !== undefined) {
      f.rafMs = raf - this.previousRaf;
      f.submitMs = submitted - start;
      if (this.newest !== undefined && f.newestMouseMs !== null)
        f.newestToSubmitMs = submitted - this.newest;
      f.cameraCm = camera.position.distanceTo(this.previousEye) * 100;
      f.cameraXZCm =
        100 *
        Math.hypot(
          camera.position.x - this.previousEye.x,
          camera.position.z - this.previousEye.z,
        );
      if (f.steps === 0 && this.tickXZCm !== null)
        f.expectedXZCm = (this.tickXZCm * f.frameMs) / (1000 * PHYSICS_STEP);
      f.turnDeg = this.forward.angleTo(this.previousForward) * (180 / Math.PI);
      f.targetGapCm = camera.position.distanceTo(this.targetingEye) * 100;
      this.history[this.count++ % traceCapacity] = f;
    }
    this.previousRaf = raf;
    this.oldest = this.newest = undefined;
    this.previousEye.copy(camera.position);
    this.previousForward.copy(this.forward);
    this.frame = new FrameSample();
  }

  frames(limit = traceCapacity) {
    const length = Math.min(limit, this.history.length);
    const start = this.count - length;
    return Array.from(
      { length },
      (_, i) => this.history[(start + i) % traceCapacity],
    );
  }
}

export function summarizeTiming(
  frames: FrameSample[],
  longFrameMs = defaultThreshold,
) {
  const intervals = frames.map((f) => f.frameMs);
  const durationMs = intervals.reduce((sum, ms) => sum + ms, 0);
  const changes = intervals
    .slice(1)
    .map((ms, i) => Math.abs(ms - intervals[i]));
  const locked = frames.filter((f) => f.lockMode !== "unlocked");
  // Require at least 1 mm of expected travel. Standing still or walking
  // into a wall shouldn't count, and crouching can't mask an XZ freeze.
  const betweenTicks = frames.filter((f) => (f.expectedXZCm ?? 0) >= 0.1);
  const edges = frames.flatMap((f) => f.edges ?? []);
  const mouse = (read: (f: FrameSample) => number | null) =>
    distribution(locked.map(read).filter((v) => v !== null));
  return {
    frames: frames.length,
    durationMs,
    fps: durationMs ? (1000 * frames.length) / durationMs : 0,
    longFrameMs,
    longFrames: intervals.filter((ms) => ms > longFrameMs).length,
    frameMs: distribution(intervals),
    frameChangeMs: distribution(changes),
    rafMs: distribution(frames.map((f) => f.rafMs)),
    submitMs: distribution(frames.map((f) => f.submitMs)),
    physicsMs: distribution(frames.map((f) => f.physicsMs)),
    steps: frames.reduce((n, f) => n + f.steps, 0),
    cameraCm: distribution(frames.map((f) => f.cameraCm)),
    betweenTickFrames: betweenTicks.length,
    frozenBetweenTicks: betweenTicks.filter((f) => f.cameraXZCm < 0.01).length,
    turnDeg: distribution(frames.map((f) => f.turnDeg)),
    targetGapCm: distribution(frames.map((f) => f.targetGapCm)),
    lockedFrames: locked.length,
    lockMode: frames.at(-1)?.lockMode ?? "unlocked",
    mouseEvents: locked.reduce((n, f) => n + f.mouseEvents, 0),
    noMouseFrames: locked.filter((f) => !f.mouseEvents).length,
    multiMouseFrames: locked.filter((f) => f.mouseEvents > 1).length,
    filtered: locked.reduce((n, f) => n + f.filtered, 0),
    zeroDeltas: locked.reduce((n, f) => n + f.zeroDeltas, 0),
    maxEventGapMs: mouse((f) => f.maxEventGapMs),
    maxDispatchGapMs: mouse((f) => f.maxDispatchGapMs),
    maxDispatchDelayMs: mouse((f) => f.maxDispatchDelayMs),
    oldestMouseMs: mouse((f) => f.oldestMouseMs),
    newestMouseMs: mouse((f) => f.newestMouseMs),
    newestToSubmitMs: mouse((f) => f.newestToSubmitMs),
    buttonToTickMs: distribution(
      edges.filter((e) => e.kind === "button").map((e) => e.toTickMs),
    ),
    movementToTickMs: distribution(
      edges.filter((e) => e.kind === "movement").map((e) => e.toTickMs),
    ),
    buttonToDeadlineMs: distribution(
      edges.filter((e) => e.kind === "button").map((e) => e.toDeadlineMs),
    ),
  };
}
