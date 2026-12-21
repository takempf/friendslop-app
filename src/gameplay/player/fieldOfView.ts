import { gameConfig } from "@/config";
import { GRAPHICS_DEFAULTS } from "@/engine/rendering/settings";
import type { PerspectiveCamera } from "three";

export const BASE_FOV = GRAPHICS_DEFAULTS.fov;

/** Apply one projection before targeting. Optical zoom takes precedence over sprint. */
export function updateFieldOfView(
  camera: PerspectiveCamera,
  delta: number,
  sprinting: boolean,
  magnification: number,
) {
  const base = gameConfig.fov;
  const zooming = magnification > 1;
  const target = zooming
    ? (360 / Math.PI) *
      Math.atan(Math.tan((base * Math.PI) / 360) / magnification)
    : sprinting
      ? base * 1.08
      : base;
  if (camera.fov === target) return;
  const rate = zooming || camera.fov < base ? 16 : 5;
  const remaining = (camera.fov - target) * Math.exp(-rate * delta);
  camera.fov = Math.abs(remaining) < 0.001 ? target : target + remaining;
  camera.updateProjectionMatrix();
}
