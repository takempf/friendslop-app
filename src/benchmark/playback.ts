import type { RootState } from "@react-three/fiber";
import { route, setShot } from "./route";
import { report, type Sample } from "./report";

// Time the interval *following* each submission. A final callback closes the
// last sample. Never force a GPU sync in the on-display run.
export function playback(
  {
    gl,
    camera,
    advance,
  }: Pick<RootState, "camera" | "advance"> & {
    gl: { info: Pick<RootState["gl"]["info"], "render" | "reset"> };
  },
  setTime: (ms: number) => void,
  frames?: number,
) {
  const steps = route(frames);
  const samples: Sample[] = [];
  let pending: Sample | undefined;
  let last = 0;
  return (now: number) => {
    if (pending) {
      if (now <= last)
        throw Error("Display timestamps stopped advancing. Try another run.");
      pending.frameMs = now - last;
      samples.push(pending);
      pending = undefined;
    }
    const next = steps.next();
    if (next.done) return report(samples);
    const { shot, progress, seconds, skyTime, warmup } = next.value;
    setShot(camera, shot, progress);
    setTime(skyTime);
    gl.info.reset();
    const start = performance.now();
    advance(seconds, false);
    const submitMs = performance.now() - start;
    if (!warmup) {
      const { calls: draws, triangles } = gl.info.render;
      if (!draws || !triangles)
        throw Error("No scene rendered during the benchmark.");
      pending = { shot, submitMs, frameMs: 0, draws, triangles, gpuMs: null };
      last = now;
    }
  };
}
