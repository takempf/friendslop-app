import { useSyncExternalStore } from "react";
import type { report } from "./report";

const key = "friendslop.benchmark.v2";

// Only the summary crosses tabs. Keep the individual frames in the JSON export.
export function saveLastRun(
  {
    recordedAt,
    total,
    sceneHeight,
    width,
    height,
    longFrameMs,
    settings,
  }: ReturnType<typeof report> & {
    sceneHeight?: number;
    width?: number;
    height?: number;
  },
  uncappedFps: number,
) {
  const { fps, frameMs, frames, longFrames } = total;
  const { p95, p99 } = frameMs;
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        recordedAt,
        sceneHeight,
        width,
        height,
        longFrameMs,
        settings,
        fps,
        p95,
        p99,
        frames,
        longFrames,
        uncappedFps,
      }),
    );
  } catch {
    // The full report and download still work if storage is full.
  }
}

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  return () => window.removeEventListener("storage", refresh);
}

export function useLastRun() {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key));
  if (!raw) return null;
  try {
    const run: {
      recordedAt: string;
      sceneHeight?: number;
      width?: number;
      height?: number;
      longFrameMs?: number;
      settings?: ReturnType<typeof report>["settings"];
      fps: number;
      p95: number;
      p99: number;
      frames: number;
      longFrames: number;
      uncappedFps?: number;
    } = JSON.parse(raw);
    const { recordedAt, fps, p95, p99, frames, longFrames, uncappedFps } = run;
    if (
      uncappedFps !== undefined &&
      (!Number.isFinite(uncappedFps) || uncappedFps <= 0)
    )
      return null;
    if (
      [run.sceneHeight, run.width, run.height].some(
        (value) =>
          value !== undefined && (!Number.isSafeInteger(value) || value <= 0),
      )
    )
      return null;
    return [
      Date.parse(recordedAt),
      fps,
      p95,
      p99,
      frames,
      longFrames,
      run.longFrameMs ?? 0,
    ].every(Number.isFinite)
      ? run
      : null;
  } catch {
    return null;
  }
}
