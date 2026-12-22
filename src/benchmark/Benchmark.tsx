import { downloadJson } from "@/utils/downloadJson";
import { Button } from "tk-design-system";
import { useCallback, useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { GameCanvas } from "@/app/GameCanvas";
import { BenchmarkScene } from "./BenchmarkScene";
import { Replay } from "./replay";
import { materialBurst } from "./materials";
import { RangeHUD } from "@/games/firingRange/RangeHUD";
import { Reticle } from "@/ui/hud/Reticle";
import { benchmarkHeight, labels, longFrameMs, type Segment } from "./route";
import { runUncapped } from "./uncapped";
import { saveLastRun } from "./lastRun";
import { playback } from "./playback";
import type { report } from "./report";
import { PerformanceCharts } from "./PerformanceCharts";
import "./PerformanceCharts.css";
import styles from "./Benchmark.module.css";

type Delivery = ReturnType<typeof report> & {
  sceneHeight: number;
  width: number;
  height: number;
  mode: "display";
  gameplay: ReturnType<Replay["verify"]>;
};
type Result = Delivery & {
  uncapped: Awaited<ReturnType<typeof runUncapped>> & {
    gameplay: ReturnType<Replay["verify"]>;
  };
};
type Finish = (result: Result | string) => void;

function Run({
  sceneHeight,
  outputHeight,
  finish,
  progress,
  delivery,
  onDelivery,
}: {
  sceneHeight: number;
  outputHeight: number;
  delivery?: Delivery;
  onDelivery: (report: Delivery) => void;
  finish: Finish;
  progress: (label: string) => void;
}) {
  const get = useThree((s) => s.get);
  const [run] = useState(() => new Replay());
  useEffect(() => {
    const state = get();
    const { info, domElement } = state.gl;
    const { width, height } = domElement;
    const previous = info.autoReset;
    info.autoReset = false;
    function show(view: Segment | "warmup") {
      const label = view === "warmup" ? view : labels[view];
      progress(`${delivery ? "Uncapped" : "Frame delivery"} · ${label}`);
    }
    const controller = new AbortController();
    const { signal } = controller;
    const step =
      !delivery &&
      playback(state, run.prepare, {
        onView: show,
        context: state.gl.getContext(),
        signal,
      });
    let id = 0;
    function abort() {
      cancelAnimationFrame(id);
      controller.abort();
      finish(
        "The tab or display changed during the run. Keep it visible at a fixed size and try again.",
      );
    }
    const interrupted = () =>
      document.hidden ||
      domElement.width !== width ||
      domElement.height !== height;
    async function frame(now: number) {
      if (interrupted()) return abort();
      try {
        if (step) {
          const stats = step(now);
          if (!stats) {
            id = requestAnimationFrame(frame);
            return;
          }
          onDelivery({
            ...stats,
            sceneHeight,
            width,
            height,
            mode: "display",
            gameplay: run.verify(),
          });
          return;
        }
        if (!delivery || delivery.width !== width || delivery.height !== height)
          return abort();
        const stats = await runUncapped(state, run.prepare, {
          signal,
          onView: show,
        });
        if (signal.aborted) return;
        if (interrupted()) return abort();
        const uncapped = { ...stats, gameplay: run.verify() };
        saveLastRun(delivery, uncapped.total.fps);
        finish({ ...delivery, uncapped });
      } catch (error) {
        if (signal.aborted) return;
        finish(error instanceof Error ? error.message : "Benchmark failed");
      }
    }
    show("warmup");
    if (delivery) void frame(0);
    else id = requestAnimationFrame(frame);
    window.addEventListener("resize", abort);
    document.addEventListener("visibilitychange", abort);
    domElement.addEventListener("webglcontextlost", abort);
    return () => {
      cancelAnimationFrame(id);
      controller.abort();
      info.autoReset = previous;
      window.removeEventListener("resize", abort);
      document.removeEventListener("visibilitychange", abort);
      domElement.removeEventListener("webglcontextlost", abort);
    };
  }, [get, finish, progress, delivery, onDelivery, run, sceneHeight]);
  return (
    <BenchmarkScene
      run={run}
      sceneHeight={sceneHeight}
      outputHeight={outputHeight}
    />
  );
}

function WoodResults({ gameplay: g }: { gameplay: Replay["results"] }) {
  return (
    <p className={styles.note}>
      Wood destruction · {g.boxRounds} rounds into {g.crates} crates,{" "}
      {g.plankRounds} into the wall. Broke {g.panels} panels, {g.planks} planks
      and {g.supports} supports. Peak of {g.peakFragments} moving fragments.
    </p>
  );
}

function UncappedTable({ result }: { result: Result }) {
  const { uncapped, budgetMs } = result;
  const rows = [
    ...uncapped.segments,
    { shot: "Overall" as const, ...uncapped.total },
  ];
  return (
    <>
      <h2>Uncapped rendering</h2>
      <WoodResults gameplay={uncapped.gameplay} />
      <div className={styles.scroll}>
        <table aria-label="Uncapped rendering">
          <thead>
            <tr>
              <th>Scene</th>
              <th>FPS</th>
              <th>Mean</th>
              <th>Headroom</th>
              <th>Elapsed</th>
              <th>CPU submit p95</th>
              <th>CPU p99</th>
              <th>CPU over {budgetMs.toFixed(2)} ms</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.shot}>
                <th scope="row">
                  {s.shot === "Overall" ? s.shot : labels[s.shot]}
                </th>
                <td>
                  <strong>{s.fps.toFixed(1)}</strong>
                </td>
                <td>{s.meanMs.toFixed(2)} ms</td>
                <td className={s.headroomMs < 0 ? styles.over : styles.spare}>
                  {s.headroomMs.toFixed(2)} ms ({s.headroomPercent.toFixed(1)}%)
                </td>
                <td>{(s.elapsedMs / 1000).toFixed(3)} s</td>
                <td>{s.submitMs.p95.toFixed(2)} ms</td>
                <td>{s.submitMs.p99.toFixed(2)} ms</td>
                <td>
                  {s.submitOverBudget} / {s.frames}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        The GPU completed {uncapped.total.frames} frames in{" "}
        {(uncapped.total.elapsedMs / 1000).toFixed(3)} seconds. Headroom
        compares the mean frame time with the {budgetMs.toFixed(2)} ms budget.
      </p>
    </>
  );
}

export default function Benchmark() {
  const params = new URLSearchParams(window.location.search);
  const scene = Number(params.get("scene")),
    output = Number(params.get("output"));
  const current =
    Number.isSafeInteger(scene) &&
    Number.isSafeInteger(output) &&
    scene > 0 &&
    output >= scene &&
    output <=
      Math.ceil(
        Math.max(window.innerHeight, window.screen.height) *
          (window.devicePixelRatio || 1),
      );
  const sceneHeight = current ? scene : benchmarkHeight;
  const outputHeight = current ? output : benchmarkHeight;
  const [delivery, onDelivery] = useState<Delivery>();
  const [result, finish] = useState<Result | string>();
  const progressOutput = useRef<HTMLOutputElement>(null);
  const progress = useCallback((label: string) => {
    if (progressOutput.current) progressOutput.current.textContent = label;
  }, []);
  if (!result)
    return (
      <>
        <GameCanvas
          dpr={(outputHeight + 0.01) / window.innerHeight}
          frameloop="never"
        >
          {/* Each pass needs intact targets, fresh gear and an unbroken lab. */}
          <Run
            outputHeight={outputHeight}
            sceneHeight={sceneHeight}
            key={delivery ? "uncapped" : "display"}
            delivery={delivery}
            onDelivery={onDelivery}
            finish={finish}
            progress={progress}
          />
        </GameCanvas>
        <Reticle />
        <RangeHUD />
        <output ref={progressOutput} className={styles.progress}>
          Measuring delivery · {sceneHeight}p scene · {outputHeight}p output
        </output>
      </>
    );
  return (
    <main className={styles.page}>
      <section>
        <header>
          <div>
            <h1>Summit benchmark</h1>
            {typeof result !== "string" && (
              <p>
                {result.sceneHeight}p scene · {result.width} × {result.height} ·{" "}
                {result.total.frames} frames per pass · 120 FPS target
              </p>
            )}
          </div>
          <div>
            {typeof result !== "string" && (
              <Button
                variant="primary"
                onClick={() => downloadJson("summit-benchmark.json", result)}
              >
                Save JSON
              </Button>
            )}
            <Button onClick={() => window.location.reload()}>Run again</Button>
          </div>
        </header>
        {typeof result === "string" ? (
          <p role="alert">{result}</p>
        ) : (
          <>
            <PerformanceCharts result={result} />
            <details>
              <summary>Timing tables and gameplay checks</summary>
              <p className={styles.note}>
                Both passes verified a miss, a two-pointer and a three-pointer,{" "}
                {result.gameplay.targets} range targets, the load and pool
                tests, the pendulum, a standing dummy, the pachinko drop (
                {result.gameplay.dummies} dummies, {result.gameplay.barrels}{" "}
                barrels) and {result.gameplay.detonations} barrel detonations.{" "}
                Each pass also checked particle sprays and persistent decals
                from {materialBurst.rounds} shots each on concrete, glass,
                obsidian and wood, plus a fracture around a concrete corner.
                Both passes checked the weather front, rain, snow, fog, room
                lighting and the transition from daylight to moonlight and back.
              </p>
              <UncappedTable result={result} />
              <h2>Frame delivery</h2>
              <WoodResults gameplay={result.gameplay} />
              <div className={styles.scroll}>
                <table aria-label="Frame delivery">
                  <thead>
                    <tr>
                      <th>Scene</th>
                      <th>FPS</th>
                      <th>p50</th>
                      <th>p95</th>
                      <th>p99</th>
                      {result.total.gpuMs && <th>GPU p95</th>}
                      <th>Over {result.budgetMs.toFixed(2)} ms</th>
                      <th>Over {longFrameMs} ms</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...result.segments,
                      { shot: "Overall" as const, ...result.total },
                    ].map((s) => (
                      <tr key={s.shot}>
                        <th>
                          {s.shot === "Overall" ? s.shot : labels[s.shot]}
                        </th>
                        <td>{s.fps.toFixed(1)}</td>
                        <td>{s.frameMs.p50.toFixed(2)}</td>
                        <td>{s.frameMs.p95.toFixed(2)}</td>
                        <td>{s.frameMs.p99.toFixed(2)}</td>
                        {result.total.gpuMs && (
                          <td>
                            {s.gpuMs ? `${s.gpuMs.p95.toFixed(2)} ms` : "—"}
                          </td>
                        )}
                        <td>{s.overBudget}</td>
                        <td>{s.longFrames}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.note}>
                Intervals in milliseconds include display refresh and browser
                scheduling. Small variations around {result.budgetMs.toFixed(2)}{" "}
                ms can count as over budget.{" "}
                {result.total.gpuMs
                  ? "GPU p95 uses sampled frames."
                  : "Separate GPU timing is unavailable on this device."}
              </p>
            </details>
          </>
        )}
        {new URLSearchParams(window.location.search).get("benchmark") ===
        "menu" ? (
          <p>Close this tab to return to the game menu.</p>
        ) : (
          <a href={window.location.pathname}>Back to lobby</a>
        )}
      </section>
    </main>
  );
}
