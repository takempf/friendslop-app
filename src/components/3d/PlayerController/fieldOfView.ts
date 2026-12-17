import type { PerspectiveCamera } from "three";

export const BASE_FOV = 70;
const SPRINT_FOV = BASE_FOV * 1.15;

/** Apply one projection before targeting. Optical zoom takes precedence over sprint. */
export function updateFieldOfView(
  camera: PerspectiveCamera,
  delta: number,
  sprinting: boolean,
  magnification: number,
) {
  const zooming = magnification > 1;
  const target = zooming
    ? (360 / Math.PI) *
      Math.atan(Math.tan((BASE_FOV * Math.PI) / 360) / magnification)
    : sprinting
      ? SPRINT_FOV
      : BASE_FOV;
  if (camera.fov === target) return;
  const rate = zooming || camera.fov < BASE_FOV ? 16 : 5;
  const remaining = (camera.fov - target) * Math.exp(-rate * delta);
  camera.fov = Math.abs(remaining) < 0.001 ? target : target + remaining;
  camera.updateProjectionMatrix();
}
