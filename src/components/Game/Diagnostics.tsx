import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { metrics, Samples } from "@/gameplay/metrics";
import { PHYSICS_PRIORITY } from "@/gameplay/frameOrder";
import { useGameSync } from "@/sync/GameSyncProvider";
function beginMeasurement(info: import("three").WebGLInfo) {
  const reset = info.autoReset;
  info.autoReset = false;
  Object.assign(metrics, {
    enabled: true,
    frame: new Samples(),
    physics: new Samples(),
    delay: new Samples(),
    age: new Samples(),
    bytes: 0,
  });
  return () => {
    metrics.enabled = false;
    info.autoReset = reset;
    info.reset();
  };
}
export function Diagnostics({ sceneHeight }: { sceneHeight: number }) {
  const { getPlayers } = useGameSync();
  const info = useThree((state) => state.gl.info);
  const start = useRef(0),
    last = useRef(0);
  useEffect(() => {
    last.current = performance.now();
    return beginMeasurement(info);
  }, [info]);
  useFrame((_, dt) => {
    metrics.frame.add(dt * 1000);
    const now = performance.now(),
      elapsed = now - last.current;
    if (elapsed >= 1000) {
      const panel = document.getElementById("diagnostics");
      if (panel)
        panel.textContent = [
          `${sceneHeight}p · ${getPlayers().size + 1} players · p50 / p95 / p99 ms`,
          "Frame  " + metrics.frame.percentiles(),
          "Physics  " + metrics.physics.percentiles(),
          "Input to tick  " + metrics.delay.percentiles(),
          "Packet age  " + metrics.age.percentiles(),
          `${info.render.calls} draws · ${info.memory.geometries} geometries · ${info.memory.textures} textures`,
          `${(metrics.bytes / elapsed).toFixed(1)} kB/s presence payload · GPU time unavailable`,
        ].join("\n");
      last.current = now;
      metrics.bytes = 0;
    }
    info.reset();
  }, -2);
  useFrame(() => {
    start.current = performance.now();
  }, PHYSICS_PRIORITY - 0.001);
  useFrame(() => {
    metrics.physics.add(performance.now() - start.current);
  }, PHYSICS_PRIORITY + 0.001);
  return null;
}
