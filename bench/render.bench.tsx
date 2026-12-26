import { test, expect, vi } from "vitest";
import { createRoot, extend, unmountComponentAtNode } from "@react-three/fiber";
import { useEffect, Suspense } from "react";
import * as THREE from "three";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { offscreen } from "./native";
import { chartReport } from "./charts";
import { Weather, isWeatherMode } from "@/world/environment/weather/Weather";
import { gameCamera } from "@/app/camera";
import { gameConfig } from "@/config";
import { impactPanels } from "@/constants/range";
import { graphicsSnapshot, QUALITY_PRESETS } from "@/engine/rendering/settings";
import { readBenchmarkGraphics } from "@/benchmark/graphics";
import {
  benchmarkHeight,
  budgetMs,
  defaultFrames,
  longFrameMs,
  route,
  startTime,
  scenes,
  environmentScenes,
} from "@/benchmark/route";
import { report, type Sample } from "@/benchmark/report";
import { runUncapped } from "@/benchmark/uncapped";

test("Summit gameplay frame budget", async () => {
  const checkWood = process.env.BENCH_CHECK === "wood";
  const materialsOnly = process.env.BENCH_MATERIALS === "1";
  const condition = process.env.BENCH_WEATHER ?? "auto";
  const seed = Number(process.env.BENCH_WEATHER_SEED ?? 8846);
  const start = Number(process.env.BENCH_TIME_MS ?? startTime);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(seed))
    throw Error("Invalid weather seed or start time");
  if (!isWeatherMode(condition) && condition !== "transition")
    throw Error("Invalid BENCH_WEATHER");
  const initial = condition === "transition" ? "clear" : condition;
  const windowsOnly = process.env.BENCH_WINDOWS === "1";
  const environmentOnly = process.env.BENCH_ENVIRONMENT === "1";
  if (
    environmentOnly &&
    (windowsOnly ||
      materialsOnly ||
      checkWood ||
      process.env.BENCH_WEATHER ||
      process.env.BENCH_TIME_MS)
  )
    throw Error("BENCH_ENVIRONMENT uses its own views, weather and time.");
  const review = process.env.WEATHER_REVIEW === "1";
  const views = environmentOnly
    ? environmentScenes
    : windowsOnly
      ? (["windows"] as const)
      : materialsOnly
        ? impactPanels.map((p) => p.id)
        : scenes;
  if (windowsOnly && (materialsOnly || checkWood))
    throw Error("BENCH_WINDOWS only measures the moving court window view.");
  if (materialsOnly && checkWood)
    throw Error(
      "BENCH_CHECK=wood requires the full route with crate destruction.",
    );
  if (checkWood && process.env.BENCH_UNCAPPED === "0")
    throw Error("BENCH_CHECK=wood requires the uncapped pass.");
  const performancePreset = process.env.BENCH_PRESET === "Performance";
  const file = process.env.BENCH_SETTINGS;
  if (file && process.env.BENCH_PRESET)
    throw Error("Choose either BENCH_SETTINGS or BENCH_PRESET.");
  const capture = file ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const current = file ? readBenchmarkGraphics(capture) : undefined;
  const height =
    current?.height ??
    (performancePreset
      ? QUALITY_PRESETS.Performance.sceneHeight
      : benchmarkHeight);
  const width = current?.width ?? Math.round((height * 16) / 9);
  const sceneHeight = current?.sceneHeight ?? height;
  // Offscreen passes have no display clock. Score against the captured
  // target while still feeding the GPU as fast as it can render.
  const capturedBudget = capture?.budgetMs ?? 1000 / capture?.frameTarget;
  const targetBudget =
    current &&
    Number.isFinite(capturedBudget) &&
    capturedBudget >= 1000 / 360 &&
    capturedBudget <= 1000 / 30
      ? capturedBudget
      : budgetMs;
  const previous = graphicsSnapshot(gameConfig);
  const started = performance.now();
  const { gl, canvas } = await offscreen(width, height);
  const palette = vi.spyOn(
    await import("@/world/summit/materials/materials"),
    "makePalette",
  );
  const building = vi.spyOn(
    await import("@/world/summit/architecture/architecture"),
    "createArchitecture",
  );
  const { BenchmarkScene } = await import("@/benchmark/BenchmarkScene");
  const { Replay } = await import("@/benchmark/replay");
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
    if (current) Object.assign(gameConfig, current.settings);
    else if (performancePreset)
      Object.assign(gameConfig, QUALITY_PRESETS.Performance);
    let ready = false;
    function Ready() {
      useEffect(() => {
        ready = true;
      }, []);
      return null;
    }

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
    if (disabled.includes("post")) {
      gameConfig.ditherEnabled = gameConfig.crtEnabled = false;
      gameConfig.antiAliasing = "off";
      gameConfig.sharpness = 0;
    }
    async function mount(pass: string) {
      palette.mockClear();
      building.mockClear();
      ready = false;
      const weather = new Weather(seed, initial);
      const run = new Replay(weather);
      if (condition === "transition") {
        weather.update(start);
        weather.select("storm");
        run.epoch = () => start + run.frame.progress * 6000;
      } else if (process.env.BENCH_TIME_MS)
        run.epoch = () => start + run.frame.seconds * 1000;
      const store = root.render(
        <Suspense fallback={null} key={pass}>
          <BenchmarkScene
            run={run}
            sceneHeight={sceneHeight}
            outputHeight={height}
          />
          <Ready />
        </Suspense>,
      );
      await vi.waitFor(() => expect(ready).toBe(true), { timeout: 15000 });
      expect(palette).toHaveBeenCalledOnce();
      expect(building).toHaveBeenCalledOnce();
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
      return { state, run, weather };
    }
    const mountStart = performance.now();
    const { state, run, weather } = await mount("latency");
    const readyAt = performance.now();
    const startup = {
      setupMs: mountStart - started,
      mountMs: readyAt - mountStart,
      firstFrameMs: 0,
      firstPlayableMs: 0,
      firstPrograms: 0,
    };
    // Sample the actual first visible batches. Replay timing can shift by
    // a tick, so don't hard-code the frame numbers of earlier captures.
    const batches = [
      "range:particles",
      "props:bullet-holes",
      "props:glass-marks",
      "props:stone-breaks",
    ];
    if (!materialsOnly)
      batches.push("range:bullet-holes", "props:wrapped-breaks");
    if (windowsOnly || environmentOnly) batches.length = 0;
    const pending = new Map(
      batches.map((name) => [name, state.scene.getObjectByName(name)!]),
    );
    const firstHits: Record<string, Sample> = {};
    const samples: Sample[] = [];
    let firstBreakSubmitMs: number | undefined;
    // Run a full six seconds in real time so the time-of-day display and
    // cached shadows also update at the normal cadence during the change.
    const count = Number(
      process.env.BENCH_FRAMES ??
        (condition === "transition"
          ? Math.ceil(6000 / budgetMs)
          : defaultFrames),
    );
    const device = gl.getParameter(gl.RENDERER);
    console.log(device);
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const q = timer ? gl.createQuery() : null;
    for (const frame of route(count, views)) {
      const { shot, seconds, warmup } = frame;
      run.prepare(state.camera, frame);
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
      if (!startup.firstFrameMs) {
        startup.firstFrameMs = frameMs;
        startup.firstPlayableMs = performance.now() - started;
        startup.firstPrograms = renderer.info.programs!.length;
      }
      const gpuMs =
        q &&
        gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) &&
        !gl.getParameter(timer.GPU_DISJOINT_EXT)
          ? gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
          : null;
      const { calls: draws, triangles } = renderer.info.render;
      if (!warmup) {
        if (shot === "timber" && run.results.peakFragments > 0)
          firstBreakSubmitMs ??= submitMs;
        const sample = { shot, frameMs, submitMs, gpuMs, draws, triangles };
        samples.push(sample);
        for (const [name, mesh] of pending) {
          if (!mesh.visible) continue;
          firstHits[name] = sample;
          pending.delete(name);
        }
      }
    }
    if (q) gl.deleteQuery(q);
    expect(gl.getError()).toBe(gl.NO_ERROR);
    expect(samples.every((s) => s.draws > 10 && s.triangles > 10000)).toBe(
      true,
    );
    const result = report(samples, views, targetBudget);
    console.log("Startup", startup);
    if (batches.length) console.table(firstHits);
    expect([...pending.keys()]).toEqual([]);
    const verify = (replay: InstanceType<typeof Replay>) => {
      if (environmentOnly) return { environment: replay.environment.verify() };
      if (windowsOnly) return replay.results;
      if (materialsOnly) return replay.verifyMaterials();
      return replay.verify();
    };
    const gameplay = verify(run);
    if (environmentOnly) console.log("Environment", gameplay);
    if (!windowsOnly && !environmentOnly)
      console.table(
        Object.entries(run.results.materials).map(
          ([panel, { burst, settled }]) => ({
            panel,
            hits: burst.hits,
            sprays: burst.sprays,
            settledSprays: settled.sprays,
            holes: settled.holes,
            breaks: settled.breaks,
          }),
        ),
      );
    if (!materialsOnly && !windowsOnly && !environmentOnly) {
      console.log("Gameplay", gameplay);
      console.log("First wood break CPU submit (ms)", firstBreakSubmitMs);
    }
    const second =
      process.env.BENCH_UNCAPPED === "0"
        ? undefined
        : await mount("throughput");
    const uncapped = second && {
      ...(await runUncapped(second.state, second.run.prepare, {
        frames: count,
        views,
        budgetMs: targetBudget,
      })),
      gameplay: verify(second.run),
    };
    if (uncapped && !materialsOnly)
      console.log("Uncapped gameplay", uncapped.gameplay);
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
            submit99: s.submitMs.p99.toFixed(2),
            submitOverBudget: s.submitOverBudget,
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
    const data = {
      mode: "offscreen" as const,
      sceneHeight,
      width,
      height,
      device,
      disabled,
      weather: { condition, seed, start },
      memory: {
        ...renderer.info.memory,
        programs: renderer.info.programs!.length,
      },
      ...result,
      gameplay,
      startup,
      firstHits,
      firstBreakSubmitMs,
      uncapped,
    };
    writeFileSync(out, JSON.stringify(data));
    console.log("Saved", out);
    if (!process.env.BENCH_OUT) {
      const charts = out.replace(/\.json$/, ".html");
      writeFileSync(charts, chartReport(data));
      console.log("Charts", charts);
    }
    if (process.env.BENCH_CHECK === "1") {
      for (const s of result.segments)
        expect(s.frameMs.p99, s.shot + " p99 in ms").toBeLessThanOrEqual(
          targetBudget,
        );
    }
    if (review) {
      if (
        !windowsOnly ||
        condition !== "auto" ||
        process.env.BENCH_TIME_MS ||
        second
      )
        throw Error(
          "Use WEATHER_REVIEW=1 with BENCH_WINDOWS=1 BENCH_UNCAPPED=0 and default time and weather.",
        );
      const { reviewWeather } = await import("./weatherReview");
      reviewWeather(state, run, weather);
    }
    if (checkWood) {
      const wood = uncapped!.segments.find((s) => s.shot === "timber")!;
      expect(
        second!.run.results.peakFragments,
        "moving wood fragments",
      ).toBeGreaterThanOrEqual(100);
      expect(
        firstBreakSubmitMs,
        "first break CPU submit in ms",
      ).toBeLessThanOrEqual(longFrameMs);
      expect(
        wood.submitMs.p99,
        "wood CPU submit p99 in ms",
      ).toBeLessThanOrEqual(budgetMs);
    }
  } finally {
    Object.assign(gameConfig, previous);
    await new Promise<void>((done) =>
      unmountComponentAtNode(canvas, () => done()),
    );
    gl.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});
