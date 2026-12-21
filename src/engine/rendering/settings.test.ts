// @vitest-environment happy-dom
import { expect, it, vi, afterEach } from "vitest";
import {
  gameConfig,
  updateGraphics,
  updateConfig,
  subscribeToConfig,
} from "@/config";
import { resolveResolution } from "@/engine/rendering/useRenderResolution";
import {
  GRAPHICS_DEFAULTS,
  graphicsKey,
  graphicsSnapshot,
  loadGraphics,
  matchingPreset,
  QUALITY_PRESETS,
  STYLES,
} from "./settings";

afterEach(() => {
  Object.assign(gameConfig, GRAPHICS_DEFAULTS);
  localStorage.clear();
});

it("starts with balanced dynamic resolution and the clean visual style", () => {
  const settings = loadGraphics(localStorage);
  expect(settings).toMatchObject({
    resolutionMode: "auto",
    targetFps: 60,
    sceneHeight: 1080,
    crtEnabled: false,
    ditherEnabled: false,
    crtFlicker: false,
  });
  expect(matchingPreset(QUALITY_PRESETS, settings)).toBe("Balanced");
  expect(matchingPreset(STYLES, settings)).toBe("Clean");
});

it("applies each complete preset in a single update, keeping style and user preferences", () => {
  updateGraphics({
    ...STYLES.Classic,
    cloudSteps: 12,
    cloudDetail: 1,
    cloudLightSteps: 1,
    fov: 85,
  });
  const notify = vi.fn();
  const unsubscribe = subscribeToConfig(notify);
  try {
    for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
      notify.mockClear();
      updateGraphics(preset);
      expect(notify).toHaveBeenCalledTimes(1);
      expect(matchingPreset(QUALITY_PRESETS, gameConfig)).toBe(name);
      expect(matchingPreset(STYLES, gameConfig)).toBe("Classic");
      expect(gameConfig.fov).toBe(85);
      expect(loadGraphics(localStorage)).toEqual(graphicsSnapshot(gameConfig));
    }
    updateConfig("cloudLightSteps", 1);
    expect(matchingPreset(QUALITY_PRESETS, gameConfig)).toBe("Custom");
    updateConfig("crtPitch", 4);
    expect(matchingPreset(STYLES, gameConfig)).toBe("Custom");
    updateGraphics(GRAPHICS_DEFAULTS);
    expect(loadGraphics(localStorage)).toEqual(GRAPHICS_DEFAULTS);
  } finally {
    unsubscribe();
  }
});

it("retains explicit legacy scene choices and rejects invalid stored shader and budget inputs", () => {
  for (const [key, value] of Object.entries({
    sceneHeight: 640,
    renderHeight: 1280,
    crtEnabled: "yes",
    cloudSteps: 9000,
    cloudDetail: "NaN",
    minHeight: 1080,
    antiAliasing: "unknown",
    gamma: "",
    cloudLightSteps: -2,
  }))
    localStorage.setItem(graphicsKey(key), String(value));
  expect(loadGraphics(localStorage)).toMatchObject({
    sceneHeight: 640,
    resolutionMode: "fixed",
    renderHeight: 0,
    crtEnabled: false,
    cloudSteps: 64,
    cloudDetail: 3,
    minHeight: 640,
    antiAliasing: "fxaa",
    gamma: 1,
    cloudLightSteps: 1,
  });
});
it("bounds CRT output to physical pixels and keeps percentages and auto floors independent of density", () => {
  const base = {
    ...GRAPHICS_DEFAULTS,
    sceneHeight: 720 as const,
    minHeight: 480 as const,
    crtEnabled: true,
    renderHeight: 400,
  };
  expect(resolveResolution(base, 800, 600, 2, 200)).toMatchObject({
    sceneHeight: 480,
    outputHeight: 480,
  });
  expect(
    resolveResolution({ ...base, renderHeight: 2160 }, 800, 600, 2, 900),
  ).toMatchObject({ sceneHeight: 720, outputHeight: 1200 });
  expect(
    resolveResolution(
      { ...base, crtEnabled: false, resolutionMode: "scale", renderScale: 75 },
      800,
      600,
      2,
      360,
    ),
  ).toMatchObject({ sceneHeight: 900, sceneWidth: 1200, outputHeight: 1200 });
  expect(
    resolveResolution({ ...base, resolutionMode: "native" }, 800, 600, 2),
  ).toMatchObject({ sceneHeight: 1200, outputHeight: 1200 });
  expect(
    resolveResolution({ ...base, resolutionMode: "fixed" }, 800, 600, 2, 360),
  ).toMatchObject({ sceneHeight: 720, outputHeight: 720 });
  expect(resolveResolution(base, 300, 200, 1)).toMatchObject({
    sceneHeight: 200,
    outputHeight: 200,
  });
});
