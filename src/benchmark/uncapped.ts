import type { RootState } from "@react-three/fiber";
import { distribution } from "@/utils/frameTiming";
import {
  budgetMs as standardBudget,
  route,
  type RouteFrame,
  type Segment,
} from "./route";

type Sample = {
  shot: Segment;
  submitMs: number;
};

function summarize(samples: Sample[], elapsedMs: number, budgetMs: number) {
  if (!samples.length || !Number.isFinite(elapsedMs) || elapsedMs <= 0)
    throw Error("Could not measure uncapped throughput.");
  const frames = samples.length;
  const meanMs = elapsedMs / frames;
  const headroomMs = budgetMs - meanMs;
  return {
    frames,
    elapsedMs,
    fps: (frames * 1000) / elapsedMs,
    meanMs,
    headroomMs,
    headroomPercent: (100 * headroomMs) / budgetMs,
    submitOverBudget: samples.filter((s) => s.submitMs > budgetMs).length,
    submitMs: distribution(samples.map((s) => s.submitMs))!,
  };
}

// Keep feeding the GPU independent of repaint callbacks. Every task switch
// and any wait for GPU capacity stays inside the measurement.
export async function runUncapped(
  {
    camera,
    clock,
    advance,
    gl,
  }: Pick<RootState, "camera" | "clock" | "advance" | "gl">,
  prepare: (camera: RootState["camera"], frame: RouteFrame) => void,
  {
    frames,
    budgetMs = standardBudget,
    views,
    signal,
    onView,
  }: {
    frames?: number;
    budgetMs?: number;
    views?: readonly Segment[];
    signal?: AbortSignal;
    onView?: (shot: Segment) => void;
  } = {},
) {
  const offset = clock.elapsedTime;
  const context = gl.getContext() as WebGL2RenderingContext;
  const pixel = new Uint8Array(4);
  const fences: WebGLSync[] = [];
  const samples: Sample[] = [];
  const splits: { shot: Segment; elapsedMs: number }[] = [];
  const { port1, port2 } = new MessageChannel();
  function nextTask() {
    return new Promise<void>((resolve) => {
      port1.onmessage = () => resolve();
      port2.postMessage(null);
    });
  }
  let start = 0;
  let split = 0;
  try {
    for (const frame of route(frames, views)) {
      const { shot, progress, seconds, warmup, last } = frame;
      await nextTask();
      signal?.throwIfAborted();
      // Bound queued work so a slow GPU cannot leave hundreds of frames
      // outstanding. The native ANGLE binding lacks clientWaitSync.
      if (fences.length === 4) {
        const oldest = fences[0];
        while (true) {
          const status = context.clientWaitSync(oldest, 0, 0);
          if (status === context.WAIT_FAILED) throw Error("GPU fence failed.");
          if (status !== context.TIMEOUT_EXPIRED) break;
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          signal?.throwIfAborted();
        }
        context.deleteSync(oldest);
        fences.shift();
      }
      if (!warmup && !samples.length) start = split = performance.now();
      if (!warmup && progress === 0) onView?.(shot);
      prepare(camera, frame);
      gl.info.reset();
      const before = performance.now();
      advance(offset + seconds, false);
      if (!warmup) {
        const submitMs = performance.now() - before;
        if (!gl.info.render.calls || !gl.info.render.triangles)
          throw Error("No scene rendered during the benchmark.");
        samples.push({ shot, submitMs });
      }
      if (!last && typeof context.clientWaitSync === "function") {
        const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!fence) throw Error("Could not create a GPU fence.");
        fences.push(fence);
      }
      context.flush();
      if (last) {
        // Drain only at view boundaries. The final readback is timed, so
        // queued submissions cannot inflate the number of completed frames.
        context.readPixels(
          0,
          0,
          1,
          1,
          context.RGBA,
          context.UNSIGNED_BYTE,
          pixel,
        );
        const end = performance.now();
        if (context.isContextLost() || context.getError() !== context.NO_ERROR)
          throw Error("WebGL could not complete the uncapped benchmark.");
        for (const fence of fences) context.deleteSync(fence);
        fences.length = 0;
        if (!warmup) {
          splits.push({ shot, elapsedMs: end - split });
          split = end;
        }
      }
    }
    return {
      total: summarize(samples, split - start, budgetMs),
      segments: splits.map(({ shot, elapsedMs }) => ({
        shot,
        ...summarize(
          samples.filter((s) => s.shot === shot),
          elapsedMs,
          budgetMs,
        ),
      })),
      samples,
    };
  } finally {
    port1.close();
    port2.close();
    for (const fence of fences) context.deleteSync(fence);
  }
}
