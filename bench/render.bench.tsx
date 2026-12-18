import { test, expect, vi } from "vitest";
import { createRoot, extend, unmountComponentAtNode } from "@react-three/fiber";
import { useEffect, Suspense } from "react";
import * as THREE from "three";
import { writeFileSync, mkdirSync } from "node:fs";
import { offscreen } from "./native";
import { gameCamera } from "@/components/Game/camera";
import { gameConfig } from "@/config";
import {
  benchmarkHeight,
  budgetMs,
  defaultFrames,
  route,
  setShot,
} from "@/benchmark/route";
import { report, type Sample } from "@/benchmark/report";
import { runUncapped } from "@/benchmark/uncapped";

test("Summit 1440p frame budget", async () => {
  const width = 2560,
    height = benchmarkHeight;
  const { gl, canvas } = await offscreen(width, height);
  const { GameScene } = await import("@/components/Game/GameScene");
  extend(THREE as unknown as Parameters<typeof extend>[0]);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.debug.onShaderError = (context, program, vs, fs) => {
    throw Error(
      [
        context.getProgramInfoLog(program),
        context.getShaderInfoLog(vs),
        context.getShaderInfoLog(fs),
      ].join("\n"),
    );
  };
  renderer.info.autoReset = false;
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    gl: renderer,
    shadows: true,
    camera: gameCamera,
    size: { width, height, top: 0, left: 0 },
  });
  try {
    let ready = false;
    function Ready() {
      useEffect(() => {
        ready = true;
      }, []);
      return null;
    }
    let time = 0;
    const disabled = (process.env.BENCH_DISABLE ?? "")
      .split(",")
      .filter(Boolean);
    for (const flag of disabled)
      expect([
        "panels",
        "post",
        "ao",
        "clouds",
        "shadows",
        "shadowCache",
      ]).toContain(flag);
    if (disabled.includes("clouds")) gameConfig.showClouds = false;
    if (disabled.includes("shadows")) gameConfig.shadowSize = 0;
    if (disabled.includes("ao") || disabled.includes("post"))
      gameConfig.ambientOcclusion = false;
    if (disabled.includes("post"))
      gameConfig.ditherEnabled = gameConfig.crtEnabled = false;
    const store = root.render(
      <Suspense fallback={null}>
        <GameScene
          active={false}
          sceneHeight={height}
          outputHeight={height}
          benchmarkTime={() => time}
        />
        <Ready />
      </Suspense>,
    );
    await vi.waitFor(() => expect(ready).toBe(true), { timeout: 15000 });
    const state = store.getState();
    expect(state.gl).toBe(renderer);
    expect([canvas.width, canvas.height]).toEqual([width, height]);
    if (disabled.includes("panels"))
      state.scene.traverse((o) => {
        if (o instanceof THREE.RectAreaLight) o.visible = false;
      });
    // Measure the full redraw cost that moving shadow casters can incur.
    if (disabled.includes("shadowCache"))
      state.scene.traverse((o) => {
        if (o instanceof THREE.DirectionalLight) o.shadow.autoUpdate = true;
      });
    const samples: Sample[] = [];
    const count = Number(process.env.BENCH_FRAMES ?? defaultFrames);
    const device = gl.getParameter(gl.RENDERER);
    console.log(device);
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const q = timer ? gl.createQuery() : null;
    for (const { shot, progress, seconds, skyTime, warmup } of route(count)) {
      time = skyTime;
      setShot(state.camera, shot, progress);
      renderer.info.reset();
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      const start = performance.now();
      state.advance(seconds, false);
      const submitMs = performance.now() - start;
      if (q) gl.endQuery(timer.TIME_ELAPSED_EXT);
      // Complete this frame before timing the next. This intentionally
      // measures serialized latency, including the CPU/GPU handoff.
      gl.finish();
      const frameMs = performance.now() - start;
      const gpuMs =
        q &&
        gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) &&
        !gl.getParameter(timer.GPU_DISJOINT_EXT)
          ? gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
          : null;
      const { calls: draws, triangles } = renderer.info.render;
      if (!warmup)
        samples.push({ shot, frameMs, submitMs, gpuMs, draws, triangles });
    }
    if (q) gl.deleteQuery(q);
    expect(gl.getError()).toBe(gl.NO_ERROR);
    expect(samples.every((s) => s.draws > 10 && s.triangles > 10000)).toBe(
      true,
    );
    const result = report(samples);
    const uncapped =
      process.env.BENCH_UNCAPPED === "0"
        ? undefined
        : await runUncapped(
            state,
            (ms) => {
              time = ms;
            },
            { frames: count },
          );
    console.log("Serialized frame latency");
    console.table(
      [...result.segments, { shot: "total", ...result.total }].map((s) => ({
        shot: s.shot,
        fps: s.fps.toFixed(1),
        p50: s.frameMs.p50.toFixed(2),
        p95: s.frameMs.p95.toFixed(2),
        p99: s.frameMs.p99.toFixed(2),
        submit95: s.submitMs.p95.toFixed(2),
        gpu95: s.gpuMs?.p95.toFixed(2),
        late: s.overBudget,
        draws: s.draws.p50,
        triangles: s.triangles.p50,
      })),
    );
    if (uncapped) {
      console.log("Uncapped rendering throughput");
      console.table(
        [...uncapped.segments, { shot: "total", ...uncapped.total }].map(
          (s) => ({
            shot: s.shot,
            frames: s.frames,
            elapsedMs: s.elapsedMs.toFixed(2),
            fps: s.fps.toFixed(1),
            meanMs: s.meanMs.toFixed(2),
            submit95: s.submitMs.p95.toFixed(2),
            headroomMs: s.headroomMs.toFixed(2),
            percent: s.headroomPercent.toFixed(1),
          }),
        ),
      );
    }
    const out =
      process.env.BENCH_OUT ??
      "bench/results/" + result.recordedAt.replaceAll(":", "-") + ".json";
    if (!process.env.BENCH_OUT) mkdirSync("bench/results", { recursive: true });
    writeFileSync(
      out,
      JSON.stringify({
        mode: "offscreen",
        width,
        height,
        device,
        disabled,
        ...result,
        uncapped,
      }),
    );
    console.log("Saved", out);
    if (process.env.BENCH_CHECK === "1") {
      for (const s of result.segments)
        expect(s.frameMs.p99, s.shot + " p99 in ms").toBeLessThanOrEqual(
          budgetMs,
        );
    }
  } finally {
    await new Promise<void>((done) =>
      unmountComponentAtNode(canvas, () => done()),
    );
    gl.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});
