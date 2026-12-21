export const FPS_OPTIONS = [0, 30, 60, 90, 120, 144, 165, 240] as const;

export const QUALITY_PRESETS = {
  Performance: {
    sceneHeight: 720,
    shadowSize: 512,
    ambientOcclusion: false,
    effects: "low",
    sharpness: 0,
    cloudSteps: 16,
    cloudLightSteps: 2,
    cloudDetail: 2,
  },
} as const;
