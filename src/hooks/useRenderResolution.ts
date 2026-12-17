import { useEffect, useReducer } from "react";
import { gameConfig, subscribeToConfig } from "@/config";
import { SCENE_HEIGHTS, type SceneHeight } from "@/constants/render";

export function resolveResolution(
  config: Pick<
    typeof gameConfig,
    "crtEnabled" | "sceneHeight" | "renderHeight"
  >,
  width: number,
  height: number,
  devicePixelRatio: number,
) {
  // Three floors each drawing-buffer dimension after applying the pixel ratio.
  const nativeHeight = Math.max(1, Math.floor(height * devicePixelRatio));
  const heights: SceneHeight[] = SCENE_HEIGHTS.filter((h) => h < nativeHeight);
  heights.push("native");
  const sceneHeight =
    config.sceneHeight === "native"
      ? nativeHeight
      : Math.min(config.sceneHeight, nativeHeight);
  const native = sceneHeight === nativeHeight;

  // Keep native pixel-for-pixel through the final pass. Smaller scenes can
  // still use the independently saved CRT output size.
  const outputHeight =
    config.crtEnabled && !native ? config.renderHeight : sceneHeight;
  const dpr = native ? devicePixelRatio : outputHeight / Math.max(1, height);
  const outputWidth = Math.max(1, Math.floor(width * dpr));
  return { heights, native, sceneHeight, outputHeight, outputWidth, dpr };
}

/** The full-window canvas and the graphics tab share the same live settings. */
export function useRenderResolution() {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const ratio = window.devicePixelRatio || 1;
  useEffect(() => {
    const unsubscribe = subscribeToConfig(refresh);
    // Moving between displays can change pixel density without a resize.
    const density = window.matchMedia(`(resolution: ${ratio}dppx)`);
    density.addEventListener("change", refresh);
    window.addEventListener("resize", refresh);
    return () => {
      unsubscribe();
      density.removeEventListener("change", refresh);
      window.removeEventListener("resize", refresh);
    };
  }, [ratio]);

  return resolveResolution(
    gameConfig,
    window.innerWidth,
    window.innerHeight,
    ratio,
  );
}
