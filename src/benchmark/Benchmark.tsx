import { Button } from "tk-design-system";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useThree } from "@react-three/fiber";
import { GameCanvas } from "@/components/Game/GameCanvas";
import { GameScene } from "@/components/Game/GameScene";
import { RangeHUD } from "@/games/firingRange/RangeHUD";
import { Reticle } from "@/components/HUD/Reticle/Reticle";
import { benchmarkHeight, longFrameMs } from "./route";
import { runUncapped } from "./uncapped";
import { saveLastRun } from "./lastRun";
import { playback } from "./playback";
import type { report } from "./report";
import styles from "./Benchmark.module.css";

type Result = ReturnType<typeof report> & {
  width: number;
  height: number;
  mode: "display";
  uncapped: Awaited<ReturnType<typeof runUncapped>>;
};
type Finish = (result: Result | string) => void;

function Run({
  finish,
  progress,
}: {
  finish: Finish;
  progress: RefObject<HTMLOutputElement | null>;
}) {
  const get = useThree((s) => s.get);
  const time = useRef(0);
  useEffect(() => {
    const state = get();
    const { info, domElement } = state.gl;
    const { width, height } = domElement;
    const previous = info.autoReset;
    info.autoReset = false;
    const setTime = (ms: number) => {
      time.current = ms;
    };
    const controller = new AbortController();
    const { signal } = controller;
    const step = playback(state, setTime, {
      context: state.gl.getContext(),
      signal,
    });
    let id: number;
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
        const delivery = step(now);
        if (!delivery) {
          id = requestAnimationFrame(frame);
          return;
        }
        if (progress.current)
          progress.current.textContent = "Uncapped · warmup";
        const uncapped = await runUncapped(state, setTime, {
          signal,
          onView(shot) {
            if (progress.current)
              progress.current.textContent = `Uncapped · ${shot}`;
          },
        });
        if (signal.aborted) return;
        if (interrupted()) return abort();
        saveLastRun(delivery, uncapped.total.fps);
        finish({ ...delivery, width, height, mode: "display", uncapped });
      } catch (error) {
        if (signal.aborted) return;
        finish(error instanceof Error ? error.message : "Benchmark failed");
      }
    }
    id = requestAnimationFrame(frame);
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
  }, [get, finish, progress]);
  return (
    <GameScene
      active={false}
      sceneHeight={benchmarkHeight}
      outputHeight={benchmarkHeight}
      benchmarkTime={() => time.current}
    />
  );
}

function download(result: Result) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(result)], { type: "application/json" }),
  );
  link.href = url;
  link.download = "summit-benchmark.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function UncappedTable({ result }: { result: Result }) {
  const { uncapped, budgetMs } = result;
  const rows = [...uncapped.segments, { shot: "Overall", ...uncapped.total }];
  return (
    <>
      <h2>Uncapped rendering</h2>
      <div className={styles.scroll}>
        <table aria-label="Uncapped rendering">
          <thead>
            <tr>
              <th>View</th>
              <th>FPS</th>
              <th>Mean</th>
              <th>Headroom</th>
              <th>Elapsed</th>
              <th>Submit p95</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.shot}>
                <th scope="row">{s.shot}</th>
                <td>
                  <strong>{s.fps.toFixed(1)}</strong>
                </td>
                <td>{s.meanMs.toFixed(2)} ms</td>
                <td className={s.headroomMs < 0 ? styles.over : styles.spare}>
                  {s.headroomMs.toFixed(2)} ms ({s.headroomPercent.toFixed(1)}%)
                </td>
                <td>{(s.elapsedMs / 1000).toFixed(3)} s</td>
                <td>{s.submitMs.p95.toFixed(2)} ms</td>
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
      <p className={styles.note}>
        Rendering runs independently of display refresh. Submission includes
        simulation and driver calls.
      </p>
    </>
  );
}

export default function Benchmark() {
  const [result, finish] = useState<Result | string>();
  const progress = useRef<HTMLOutputElement>(null);
  if (!result)
    return (
      <>
        <GameCanvas
          dpr={(benchmarkHeight + 0.01) / window.innerHeight}
          frameloop="never"
        >
          <Run finish={finish} progress={progress} />
        </GameCanvas>
        <Reticle />
        <RangeHUD />
        <output ref={progress} className={styles.progress}>
          Measuring delivery · {benchmarkHeight}p
        </output>
      </>
    );
  return (
    <main className={styles.page}>
      <section>
        <h1>Summit benchmark</h1>
        {typeof result === "string" ? (
          <p role="alert">{result}</p>
        ) : (
          <>
            <p>
              {result.width} × {result.height} · {result.total.frames} frames
              per pass · 120 FPS target
            </p>
            <UncappedTable result={result} />
            <h2>Frame delivery</h2>
            <div className={styles.scroll}>
              <table aria-label="Frame delivery">
                <thead>
                  <tr>
                    <th>View</th>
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
                    { shot: "Overall", ...result.total },
                  ].map((s) => (
                    <tr key={s.shot}>
                      <th>{s.shot}</th>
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
            <Button variant="primary" onClick={() => download(result)}>
              Save JSON
            </Button>
          </>
        )}
        <Button onClick={() => window.location.reload()}>Run again</Button>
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
