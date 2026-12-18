import type { Camera } from "three";
import { DAY_MS } from "@/level/Daylight";
import { COURT } from "@/constants/basketball";
import { RANGE } from "@/constants/range";

const targetFps = 120;
export const budgetMs = 1000 / targetFps;
export const longFrameMs = 1.5 * budgetMs;
export const scenes = ["atrium", "court", "windows", "range"] as const;
export type Segment = (typeof scenes)[number];
const startTime = DAY_MS * 0.18;
export const benchmarkHeight = 1440;
export const defaultFrames = 240;

export function* route(count = defaultFrames) {
  if (!Number.isSafeInteger(count) || count <= 0)
    throw Error("Frames per shot must be a positive integer");
  // Visit every shot to populate shadow, shader, geometry and texture caches.
  let tick = 0;
  for (const warmup of [true, false]) {
    const frames = warmup ? 24 : count;
    for (const shot of scenes)
      for (let i = 0; i < frames; i++) {
        yield {
          shot,
          warmup,
          last: i === frames - 1,
          progress: i / frames,
          seconds: ++tick / targetFps,
          skyTime: startTime + i * budgetMs,
        };
      }
  }
}

// Each shot runs from t=0 to t=1. Use the same poses regardless of the
// machine's speed, with continuous movement to exercise cloud and lighting updates.
export function setShot(camera: Camera, shot: Segment, t: number) {
  const pan = Math.sin(t * Math.PI * 2);
  const { x, z } = COURT;
  switch (shot) {
    case "atrium":
      camera.position.set(11 - 6 * t, 1.83, -20 + 2 * pan);
      camera.lookAt(-2, 2.6, -20 + 11 * pan);
      break;
    case "court":
      camera.position.set(x - 6 + 10 * t, 1.83, z + 4 * pan);
      camera.lookAt(x + 13, 2.8, z + 3 * pan);
      break;
    case "windows":
      camera.position.set(x - 4 + 8 * t, 1.83, z + 9);
      camera.lookAt(x + 6 * pan, 4 + 2 * pan, z + 17);
      break;
    case "range":
      camera.position.set(RANGE.x - 4 + 8 * t, 1.83, RANGE.firingLine + 1.8);
      camera.lookAt(RANGE.x + 7 * pan, 2.6, RANGE.firingLine - 22);
      break;
  }
}
