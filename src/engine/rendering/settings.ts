import { MAX_CLOUD_HEIGHT, SCENE_HEIGHTS } from "@/constants/render";

export const FPS_OPTIONS = [0, 30, 60, 90, 120, 144, 165, 240] as const;
export const SHADOW_SIZES = [0, 512, 1024, 2048, 4096] as const;
export const CLOUD_HEIGHTS = [
  96,
  128,
  160,
  192,
  240,
  288,
  320,
  360,
  400,
  MAX_CLOUD_HEIGHT,
] as const;
const levels = ["off", "low", "medium", "high"] as const;

// The same rules validate saved data and live edits. Never feed unexpected
// values to shader loop bounds, render-target sizes or frame scheduling.
function choice<const T extends string | number>(values: readonly T[]) {
  return (value: unknown) =>
    values.find((item) => String(item) === String(value));
}
function range(min: number, max: number, step = 1) {
  return (value: unknown) => {
    if (
      typeof value !== "number" &&
      (typeof value !== "string" || !value.trim())
    )
      return;
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    return Number(
      Math.min(
        max,
        Math.max(min, Math.round((n - min) / step) * step + min),
      ).toFixed(3),
    );
  };
}
function bool(value: unknown) {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
}
const strength = range(0, 1, 0.05);
const rules = {
  resolutionMode: choice(["auto", "scale", "fixed", "native"]),
  sceneHeight: choice([...SCENE_HEIGHTS, "native"] as const),
  minHeight: choice(SCENE_HEIGHTS),
  renderScale: range(25, 100, 5),
  targetFps: choice(FPS_OPTIONS),
  frameLimit: choice(FPS_OPTIONS),
  reduceBackground: bool,
  fov: range(50, 100),
  antiAliasing: choice(["off", "fxaa", "msaa2", "msaa4", "hybrid"]),
  smoothing: choice(["nearest", "linear", "bicubic"]),
  sharpness: strength,
  brightness: range(0.5, 1.5, 0.05),
  gamma: range(0.7, 1.5, 0.05),
  shadowSize: choice(SHADOW_SIZES),
  ambientOcclusion: bool,
  reflections: choice(levels),
  effects: choice(levels),
  anisotropy: choice([1, 2, 4, 8, 16] as const),
  showClouds: bool,
  stormLightning: bool,
  cloudHeight: choice(CLOUD_HEIGHTS),
  cloudSteps: range(12, 64, 2),
  cloudLightSteps: range(1, 8),
  cloudDetail: range(1, 5),
  crtEnabled: bool,
  ditherEnabled: bool,
  crtMaskStyle: choice(["aperture", "slot"]),
  crtMaskStrength: strength,
  crtScanlines: strength,
  crtPitch: range(2, 8),
  crtBloom: strength,
  crtRgbShift: strength,
  crtVignette: strength,
  crtFlicker: bool,
  renderHeight: choice([0, ...SCENE_HEIGHTS] as const),
  showFps: bool,
  diagnostics: bool,
  showPerf: bool,
};
export type GraphicsSettings = {
  [K in keyof typeof rules]: NonNullable<ReturnType<(typeof rules)[K]>>;
};

function clouds(
  showClouds: boolean,
  cloudHeight: GraphicsSettings["cloudHeight"],
  cloudSteps: number,
  cloudLightSteps: number,
  cloudDetail: number,
) {
  return { showClouds, cloudHeight, cloudSteps, cloudLightSteps, cloudDetail };
}
export const CLOUD_PRESETS = {
  Off: clouds(false, 128, 16, 2, 2),
  Low: clouds(true, 128, 16, 2, 2),
  Medium: clouds(true, 240, 28, 3, 3),
  High: clouds(true, 320, 42, 5, 5),
  Ultra: clouds(true, 480, 56, 7, 5),
};

const base = {
  resolutionMode: "auto",
  renderScale: 100,
  minHeight: 360,
  targetFps: 60,
  frameLimit: 0,
  sceneHeight: 1080,
  shadowSize: 1024,
  ambientOcclusion: true,
  effects: "medium",
  reflections: "medium",
  antiAliasing: "fxaa",
  smoothing: "bicubic",
  sharpness: 0.15,
  anisotropy: 4,
  ...CLOUD_PRESETS.Medium,
} as const;
export const QUALITY_PRESETS = {
  Battery: {
    ...base,
    sceneHeight: 480,
    frameLimit: 30,
    targetFps: 30,
    shadowSize: 0,
    ambientOcclusion: false,
    effects: "low",
    reflections: "off",
    antiAliasing: "off",
    smoothing: "linear",
    sharpness: 0,
    anisotropy: 1,
    ...CLOUD_PRESETS.Off,
  },
  Performance: {
    ...base,
    sceneHeight: 720,
    shadowSize: 512,
    ambientOcclusion: false,
    effects: "low",
    reflections: "low",
    smoothing: "linear",
    sharpness: 0,
    anisotropy: 2,
    ...CLOUD_PRESETS.Low,
  },
  Balanced: base,
  High: {
    ...base,
    sceneHeight: 1440,
    shadowSize: 2048,
    effects: "high",
    reflections: "high",
    antiAliasing: "hybrid",
    anisotropy: 8,
    ...CLOUD_PRESETS.High,
  },
  Ultra: {
    ...base,
    resolutionMode: "native",
    targetFps: 0,
    sceneHeight: "native",
    shadowSize: 4096,
    effects: "high",
    reflections: "high",
    antiAliasing: "msaa4",
    sharpness: 0,
    anisotropy: 16,
    ...CLOUD_PRESETS.Ultra,
  },
} as const satisfies Record<string, Partial<GraphicsSettings>>;
const clean = {
  crtEnabled: false,
  ditherEnabled: false,
  crtMaskStyle: "slot",
  crtMaskStrength: 0.25,
  crtScanlines: 0.25,
  crtPitch: 3,
  crtBloom: 0.3,
  crtRgbShift: 0.15,
  crtVignette: 0.2,
  crtFlicker: false,
  renderHeight: 0,
} as const;
export const STYLES = {
  Clean: clean,
  Retro: { ...clean, ditherEnabled: true },
  Classic: { ...clean, ditherEnabled: true, crtEnabled: true },
} as const;

export const GRAPHICS_DEFAULTS: GraphicsSettings = {
  ...QUALITY_PRESETS.Balanced,
  ...STYLES.Clean,
  brightness: 1,
  gamma: 1,
  fov: 65,
  reduceBackground: true,
  stormLightning: true,
  showFps: false,
  showPerf: false,
  diagnostics: false,
};
type Key = keyof GraphicsSettings;
const keys = Object.keys(rules) as Key[];
export function sameGraphics(a: GraphicsSettings, b: GraphicsSettings) {
  return keys.every((key) => a[key] === b[key]);
}
export function matchingPreset(
  presets: Record<string, Partial<GraphicsSettings>>,
  current: GraphicsSettings,
) {
  return (
    Object.keys(presets).find((name) => {
      const preset = presets[name];
      return (Object.keys(preset) as Key[]).every(
        (k) => current[k] === preset[k],
      );
    }) ?? "Custom"
  );
}
export function graphicsSnapshot(current: GraphicsSettings) {
  return Object.fromEntries(
    keys.map((key) => [key, current[key]]),
  ) as GraphicsSettings;
}
export function normalizeGraphics(values: Partial<GraphicsSettings>) {
  const result = { ...GRAPHICS_DEFAULTS };
  for (const key of keys) {
    const parsed = rules[key](values[key]);
    if (parsed !== undefined) Object.assign(result, { [key]: parsed });
  }
  if (result.sceneHeight !== "native" && result.minHeight > result.sceneHeight)
    result.minHeight = result.sceneHeight;
  return result;
}
export function graphicsKey(key: string) {
  return "friendslop_graphics_" + key;
}
export function loadGraphics(storage?: Pick<Storage, "getItem">) {
  if (!storage) return { ...GRAPHICS_DEFAULTS };
  const raw = Object.fromEntries(
    keys.map((key) => [key, storage.getItem(graphicsKey(key))]),
  );
  if (raw.resolutionMode === null && rules.sceneHeight(raw.sceneHeight)) {
    raw.resolutionMode = raw.sceneHeight === "native" ? "native" : "fixed";
  }
  // Old output sizes and smoothing belonged to the old CRT compositor.
  if (!storage.getItem(graphicsKey("resolutionMode"))) raw.renderHeight = null;
  return normalizeGraphics(raw);
}
