import type { RootState } from "@react-three/fiber";
import { route, type RouteFrame, type Segment } from "./route";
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
  prepare: (camera: RootState["camera"], frame: RouteFrame) => void,
  {
    frames,
    context,
    onView,
    signal,
  }: {
    frames?: number;
    context?: WebGLRenderingContext | WebGL2RenderingContext;
    signal?: AbortSignal;
    onView?: (shot: Segment) => void;
  } = {},
) {
  const steps = route(frames);
  const samples: Sample[] = [];
  // Sample paced frames, where a deep uncapped queue can't distort the
  // timer. Defer all result checks until after the final delivery timestamp.
  const ctx = context && "createQuery" in context ? context : undefined;
  const timer = ctx?.getExtension("EXT_disjoint_timer_query_webgl2");
  const queries = new Map<WebGLQuery, number>();
  function releaseQueries() {
    for (const query of queries.keys()) ctx!.deleteQuery(query);
    queries.clear();
  }
  signal?.addEventListener("abort", releaseQueries, { once: true });
  if (timer) ctx!.getParameter(timer.GPU_DISJOINT_EXT);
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
    if (next.done) {
      if (ctx && timer && !ctx.getParameter(timer.GPU_DISJOINT_EXT)) {
        for (const [query, index] of queries) {
          if (!ctx.getQueryParameter(query, ctx.QUERY_RESULT_AVAILABLE))
            continue;
          const ns = ctx.getQueryParameter(query, ctx.QUERY_RESULT);
          if (Number.isFinite(ns) && ns > 0) samples[index].gpuMs = ns / 1e6;
        }
      }
      releaseQueries();
      return report(samples);
    }
    const { shot, progress, seconds, warmup } = next.value;
    if (!warmup && progress === 0) onView?.(shot);
    prepare(camera, next.value);
    gl.info.reset();
    const query =
      timer && !warmup && samples.length % 8 === 0 ? ctx?.createQuery() : null;
    if (ctx && query) {
      queries.set(query, samples.length);
      ctx.beginQuery(timer.TIME_ELAPSED_EXT, query);
    }
    const start = performance.now();
    try {
      advance(seconds, false);
    } finally {
      if (ctx && query) ctx.endQuery(timer.TIME_ELAPSED_EXT);
    }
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
