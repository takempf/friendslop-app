import { gameConfig } from "@/config";
import { budgetMs, longFrameMs, scenes, type Segment } from "./route";
export interface Sample {
  shot: Segment;
  frameMs: number;
  submitMs: number;
  gpuMs: number | null;
  draws: number;
  triangles: number;
}

export function distribution(values: number[]) {
  if (!values.length) return null;
  const ordered = values.sort((a, b) => a - b);
  const percentile = (p: number) => ordered[Math.ceil(p * ordered.length) - 1];
  return {
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: percentile(1),
  };
}

export function summarize(samples: Sample[]) {
  if (!samples.length) throw Error("No benchmark samples");
  const ms = samples.map((s) => s.frameMs);
  if (!ms.every((v) => Number.isFinite(v) && v > 0))
    throw Error("Invalid frame interval");
  const total = ms.reduce((a, b) => a + b, 0);
  return {
    frames: ms.length,
    fps: (1000 * ms.length) / total,
    overBudget: ms.filter((v) => v > budgetMs).length,
    // Distinguish a missed refresh from normal sub-ms timing jitter at 120 Hz.
    longFrames: ms.filter((v) => v > longFrameMs).length,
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
export function report(samples: Sample[]) {
  const {
    crtEnabled,
    crtSmoothing,
    ditherEnabled,
    crtBloom,
    crtMaskStyle,
    crtScanlines,
    crtRgbShift,
    crtFlicker,
    shadowSize,
    ambientOcclusion,
    showClouds,
    cloudResolution,
    cloudSteps,
    cloudLightSteps,
    cloudDetail,
  } = gameConfig;
  return {
    recordedAt: new Date().toISOString(),
    settings: {
      crtEnabled,
      crtSmoothing,
      ditherEnabled,
      crtBloom,
      crtMaskStyle,
      crtScanlines,
      crtRgbShift,
      crtFlicker,
      shadowSize,
      ambientOcclusion,
      showClouds,
      cloudResolution,
      cloudSteps,
      cloudLightSteps,
      cloudDetail,
    },
    budgetMs,
    total: summarize(samples),
    segments: scenes.map((shot) => ({
      shot,
      ...summarize(samples.filter((s) => s.shot === shot)),
    })),
    samples,
  };
}
