import { useCallback, useState, useEffect, useReducer } from "react";
import { gameConfig, subscribeToConfig } from "@/config";
import { SCENE_HEIGHTS, type SceneHeight } from "@/constants/render";

export function resolveResolution(
  config: {
    crtEnabled: boolean;
    sceneHeight: SceneHeight;
    renderHeight: number;
  } & Partial<
    Pick<typeof gameConfig, "resolutionMode" | "renderScale" | "minHeight">
  >,
  width: number,
  height: number,
  devicePixelRatio: number,
  adaptiveHeight?: number,
) {
  // Three floors each drawing-buffer dimension after applying the pixel ratio.
  const nativeHeight = Math.max(1, Math.floor(height * devicePixelRatio));
  const heights: SceneHeight[] = SCENE_HEIGHTS.filter((h) => h < nativeHeight);
  heights.push("native");
  const maximum =
    config.sceneHeight === "native"
      ? nativeHeight
      : Math.min(config.sceneHeight, nativeHeight);
  const minimum = Math.min(config.minHeight ?? 360, maximum);
  const sceneHeight =
    config.resolutionMode === "native"
      ? nativeHeight
      : config.resolutionMode === "scale"
        ? Math.max(
            1,
            Math.round((nativeHeight * (config.renderScale ?? 100)) / 100),
          )
        : config.resolutionMode === "auto"
          ? Math.min(maximum, Math.max(minimum, adaptiveHeight ?? maximum))
          : maximum;
  const native = sceneHeight === nativeHeight;
  // Keep menus, text and the presentation pass at display density even when
  // the scene scales down. A manual CRT cap can never downsample the scene.
  const outputHeight =
    config.crtEnabled && config.renderHeight
      ? Math.min(nativeHeight, Math.max(sceneHeight, config.renderHeight))
      : nativeHeight;
  const dpr =
    outputHeight === nativeHeight
      ? devicePixelRatio
      : (outputHeight + 0.0001) / Math.max(1, height);
  const outputWidth = Math.max(1, Math.floor(width * dpr));
  const sceneWidth = Math.max(
    1,
    Math.round((outputWidth * sceneHeight) / outputHeight),
  );
  return {
    heights,
    nativeHeight,
    maximum,
    minimum,
    native,
    sceneHeight,
    sceneWidth,
    outputHeight,
    outputWidth,
    dpr,
  };
}

/** The full-window canvas and the graphics tab share the same live settings. */
export function useRenderResolution(adaptiveHeight?: number) {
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

  const [auto, setAuto] = useState<{ key: string; height: number }>();
  const key = [
    window.innerWidth,
    window.innerHeight,
    ratio,
    gameConfig.resolutionMode,
    gameConfig.minHeight,
    gameConfig.sceneHeight,
    gameConfig.targetFps,
    gameConfig.frameLimit,
  ].join("/");
  const onHeight = useCallback(
    (height: number) => setAuto({ key, height }),
    [key],
  );
  const resolution = resolveResolution(
    gameConfig,
    window.innerWidth,
    window.innerHeight,
    ratio,
    adaptiveHeight ?? (auto?.key === key ? auto.height : undefined),
  );
  return { ...resolution, onHeight };
}
