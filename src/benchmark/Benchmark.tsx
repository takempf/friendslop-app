import { Button } from "tk-design-system";
import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { GameCanvas } from "@/components/Game/GameCanvas";
import { GameScene } from "@/components/Game/GameScene";
import { RangeHUD } from "@/games/firingRange/RangeHUD";
import { Reticle } from "@/components/HUD/Reticle/Reticle";
import { benchmarkHeight } from "./route";
import { playback } from "./playback";
import type { report } from "./report";
import styles from "./Benchmark.module.css";

type Result = ReturnType<typeof report> & {
  width: number;
  height: number;
  mode: "display";
};
type Finish = (result: Result | string) => void;

function Run({ finish }: { finish: Finish }) {
  const get = useThree((s) => s.get);
  const time = useRef(0);
  useEffect(() => {
    const state = get();
    const { info, domElement } = state.gl;
    const { width, height } = domElement;
    const previous = info.autoReset;
    info.autoReset = false;
    const step = playback(state, (ms) => {
      time.current = ms;
    });
    let id: number;
    function abort() {
      cancelAnimationFrame(id);
      finish(
        "The tab or display changed during the run. Keep it visible at a fixed size and try again.",
      );
    }
    function frame(now: number) {
      if (
        document.hidden ||
        domElement.width !== width ||
        domElement.height !== height
      )
        return abort();
      try {
        const result = step(now);
        if (result) finish({ ...result, width, height, mode: "display" });
        else id = requestAnimationFrame(frame);
      } catch (error) {
        finish(error instanceof Error ? error.message : "Benchmark failed");
      }
    }
    id = requestAnimationFrame(frame);
    window.addEventListener("resize", abort);
    document.addEventListener("visibilitychange", abort);
    domElement.addEventListener("webglcontextlost", abort);
    return () => {
      cancelAnimationFrame(id);
      info.autoReset = previous;
      window.removeEventListener("resize", abort);
      document.removeEventListener("visibilitychange", abort);
      domElement.removeEventListener("webglcontextlost", abort);
    };
  }, [get, finish]);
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

export default function Benchmark() {
  const [result, finish] = useState<Result | string>();
  if (!result)
    return (
      <>
        <GameCanvas
          dpr={(benchmarkHeight + 0.01) / window.innerHeight}
          frameloop="never"
        >
          <Run finish={finish} />
        </GameCanvas>
        <Reticle />
        <RangeHUD />
        <output className={styles.progress}>Benchmark running · 1440p</output>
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
              {result.width} × {result.height} · {result.total.frames} frames ·
              120 FPS target
            </p>
            <table>
              <thead>
                <tr>
                  <th>View</th>
                  <th>FPS</th>
                  <th>p50</th>
                  <th>p95</th>
                  <th>p99</th>
                  <th>Over 8.33 ms</th>
                  <th>Over 12.5 ms</th>
                </tr>
              </thead>
              <tbody>
                {[...result.segments, { shot: "Overall", ...result.total }].map(
                  (s) => (
                    <tr key={s.shot}>
                      <th>{s.shot}</th>
                      <td>{s.fps.toFixed(1)}</td>
                      <td>{s.frameMs.p50.toFixed(2)}</td>
                      <td>{s.frameMs.p95.toFixed(2)}</td>
                      <td>{s.frameMs.p99.toFixed(2)}</td>
                      <td>{s.overBudget}</td>
                      <td>{s.longFrames}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
            <p>
              Frame intervals in milliseconds include display refresh timing.
              The 120 FPS budget is 8.33 ms.
            </p>
            <Button variant="primary" onClick={() => download(result)}>
              Save JSON
            </Button>
          </>
        )}
        <Button onClick={() => window.location.reload()}>Run again</Button>
        <a href={window.location.pathname}>Back to lobby</a>
      </section>
    </main>
  );
}
