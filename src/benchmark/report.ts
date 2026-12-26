import { graphicsSnapshot } from "@/engine/rendering/settings";
import { distribution } from "@/utils/frameTiming";
import { gameConfig } from "@/config";
import { budgetMs as standardBudget, scenes, type Segment } from "./route";
export interface Sample {
  shot: Segment;
  frameMs: number;
  submitMs: number;
  gpuMs: number | null;
  draws: number;
  triangles: number;
}

export function summarize(samples: Sample[], budgetMs = standardBudget) {
  if (!samples.length) throw Error("No benchmark samples");
  const ms = samples.map((s) => s.frameMs);
  if (!ms.every((v) => Number.isFinite(v) && v > 0))
    throw Error("Invalid frame interval");
  const total = ms.reduce((a, b) => a + b, 0);
  return {
    frames: ms.length,
    fps: (1000 * ms.length) / total,
    overBudget: ms.filter((v) => v > budgetMs).length,
    longFrames: ms.filter((v) => v > 1.5 * budgetMs).length,
    overDoubleBudget: ms.filter((v) => v > 2 * budgetMs).length,
    frameMs: distribution(ms)!,
    submitMs: distribution(samples.map((s) => s.submitMs))!,
    gpuMs: distribution(
      samples.flatMap((s) => (s.gpuMs === null ? [] : [s.gpuMs])),
    ),
    draws: distribution(samples.map((s) => s.draws))!,
    triangles: distribution(samples.map((s) => s.triangles))!,
  };
}
export function report(
  samples: Sample[],
  views: readonly Segment[] = scenes,
  budgetMs = standardBudget,
) {
  return {
    recordedAt: new Date().toISOString(),
    settings: graphicsSnapshot(gameConfig),
    budgetMs,
    longFrameMs: 1.5 * budgetMs,
    total: summarize(samples, budgetMs),
    segments: views.map((shot) => ({
      shot,
      ...summarize(
        samples.filter((s) => s.shot === shot),
        budgetMs,
      ),
    })),
    samples,
  };
}
