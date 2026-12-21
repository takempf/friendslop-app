import { graphicsSnapshot } from "@/engine/rendering/settings";
import { useLayoutEffect, useRef } from "react";
import { addAfterEffect, useFrame, useThree } from "@react-three/fiber";
import { gameConfig } from "@/config";
import { FrameTrace, summarizeTiming } from "@/gameplay/frameTrace";
import { metrics, Samples } from "@/gameplay/metrics";
import { PHYSICS_PRIORITY } from "@/engine/physics/frameOrder";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { getSettings } from "@/engine/input/preferences";

function summarize(frames: ReturnType<FrameTrace["frames"]>) {
  // Mark frames over 1.5 refresh intervals using the effective live target.
  return summarizeTiming(frames, Math.round(15000 / metrics.frameTarget) / 10);
}

function capture(
  trace: FrameTrace,
  sceneHeight: number,
  canvas: HTMLCanvasElement,
) {
  const frames = trace.frames();
  return {
    recordedAt: new Date().toISOString(),
    browser:
      navigator.userAgent.match(
        /(?:Firefox|Edg|Chrome|Version)\/[\d.]+/,
      )?.[0] ?? "unknown",
    sceneHeight,
    width: canvas.width,
    height: canvas.height,
    graphics: graphicsSnapshot(gameConfig),
    frameTarget: metrics.frameTarget,
    settings: {
      mouseSensitivity: getSettings().mouse,
      autoAimMouse: gameConfig.autoAimMouse,
      crt: gameConfig.crtEnabled,
      dither: gameConfig.ditherEnabled,
      ambientOcclusion: gameConfig.ambientOcclusion,
      shadowSize: gameConfig.shadowSize,
      clouds: gameConfig.showClouds,
      showFps: gameConfig.showFps,
      showPerf: gameConfig.showPerf,
    },
    summary: summarize(frames),
    frames,
  };
}

export type TimingCapture = ReturnType<typeof capture>;

type Summary = TimingCapture["summary"];

function percentiles(values: Summary["frameMs"]) {
  return values
    ? [values.p50, values.p95, values.p99].map((n) => n.toFixed(2)).join(" / ")
    : "—";
}

function timingLines(s: Summary) {
  return [
    `${s.fps.toFixed(1)} FPS · ${s.longFrames} over ${s.longFrameMs} ms · max ${s.frameMs!.max.toFixed(1)} ms`,
    "                    p50 / p95 / p99 ms",
    "Frame interval    " + percentiles(s.frameMs),
    "Browser rAF       " + percentiles(s.rafMs),
    "Interval change   " + percentiles(s.frameChangeMs),
    "CPU submit        " + percentiles(s.submitMs),
    `Physics (${s.steps} ticks) ` + percentiles(s.physicsMs),
    "Move to tick      " + percentiles(s.movementToTickMs),
    "Button to tick    " + percentiles(s.buttonToTickMs),
    ...(s.lockedFrames
      ? [
          `Mouse · ${s.lockMode} · ${s.mouseEvents} events / ${s.lockedFrames} frames`,
          `${s.noMouseFrames} empty · ${s.multiMouseFrames} multiple · ${s.filtered} filtered`,
          "Dispatch gap      " + percentiles(s.maxDispatchGapMs),
          "Event to handler  " + percentiles(s.maxDispatchDelayMs),
          "Newest to sample  " + percentiles(s.newestMouseMs),
          "Newest to submit  " + percentiles(s.newestToSubmitMs),
        ]
      : ["Mouse · unlocked"]),
    `Camera p95 · ${s.cameraCm!.p95.toFixed(2)} cm · ${s.turnDeg!.p95.toFixed(3)}°`,
    s.betweenTickFrames
      ? `Camera frozen between ticks · ${s.frozenBetweenTicks}/${s.betweenTickFrames}`
      : "Camera frozen between ticks · —",
    `Target to eye p95 · ${s.targetGapCm!.p95.toFixed(2)} cm`,
    "Packet age (ms)   " + metrics.age.percentiles(),
  ];
}

export function Diagnostics({
  sceneHeight,
  onCapture,
}: {
  sceneHeight: number;
  onCapture: (capture: TimingCapture) => void;
}) {
  const { getPlayers } = useGameSync();
  const get = useThree((state) => state.get);
  const start = useRef<number | null>(null);
  const physics = useRef(0);
  const height = useRef(sceneHeight);
  useLayoutEffect(() => {
    const { gl, camera } = get();
    const { info } = gl;
    const reset = info.autoReset;
    info.autoReset = false;
    const trace = new FrameTrace();
    metrics.trace = trace;
    metrics.age = new Samples();
    metrics.bytes = 0;
    let last = performance.now();
    let count = 0;

    // Fiber passes the browser's animation timestamp to this global callback.
    // Only close frames started by this canvas, including its final CRT pass.
    const unsubscribe = addAfterEffect((timestamp) => {
      if (start.current === null) return;
      const now = performance.now();
      trace.finish(timestamp, start.current, now, camera);
      start.current = null;
      count++;
      const elapsed = now - last;
      if (elapsed < 1000) return;
      const panel = document.getElementById("diagnostics");
      const frames = trace.frames(count);
      if (panel && frames.length)
        panel.textContent = [
          ...timingLines(summarize(frames)),
          `${height.current}p · ${getPlayers().size + 1} players · ${(metrics.bytes / elapsed).toFixed(1)} kB/s presence`,
          `${info.render.calls} draws · ${info.memory.geometries} geometries · ${info.memory.textures} textures`,
          "GPU time unavailable",
        ].join("\n");
      count = 0;
      last = now;
      metrics.bytes = 0;
    });
    return () => {
      unsubscribe();
      start.current = null;
      metrics.trace = null;
      info.autoReset = reset;
      info.reset();
      const result = capture(trace, height.current, gl.domElement);
      if (result.frames.length) onCapture(result);
    };
  }, [get, getPlayers, onCapture]);

  useFrame(({ gl }, dt) => {
    if (!metrics.trace) return;
    start.current = performance.now();
    height.current = sceneHeight;
    metrics.trace.frame.sceneHeight = sceneHeight;
    metrics.trace.frame.frameMs = dt * 1000;
    gl.info.reset();
  }, -2);
  useFrame(({ camera }) => {
    metrics.trace?.targetingEye.copy(camera.position);
    physics.current = performance.now();
  }, PHYSICS_PRIORITY - 0.001);
  useFrame(() => {
    if (metrics.trace)
      metrics.trace.frame.physicsMs = performance.now() - physics.current;
  }, PHYSICS_PRIORITY + 0.001);
  return null;
}
