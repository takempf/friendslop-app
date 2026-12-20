/** Fixed scene heights in physical pixels. Native follows the current display. */
export const SCENE_HEIGHTS = [
  360, 480, 640, 720, 900, 1080, 1440, 1800, 2160,
] as const;
export type SceneHeight = (typeof SCENE_HEIGHTS)[number] | "native";

export const MAX_CLOUD_HEIGHT = 320;
export const MENU_FPS = 15;

/** Resolution (width and height) for the main directional light shadow map. */
export const SHADOW_MAP_SIZE = 2048;
