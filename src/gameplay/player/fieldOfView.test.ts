import { gameConfig } from "@/config";
import { PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { BASE_FOV, updateFieldOfView } from "./fieldOfView";

describe("player field of view", () => {
  it("keeps the idle projection still across uneven frame times", () => {
    const camera = new PerspectiveCamera(BASE_FOV);
    const update = vi.spyOn(camera, "updateProjectionMatrix");
    for (const fps of [120, 30, 60, 240, 15, 144, 60]) {
      updateFieldOfView(camera, 1 / fps, false, 1);
      expect(camera.fov).toBe(65);
    }
    expect(update).not.toHaveBeenCalled();
  });

  it.each([30, 60, 120, 144, 240])(
    "eases through sprint, 2x aim and release at %i FPS",
    (fps) => {
      const camera = new PerspectiveCamera(BASE_FOV);
      const baseScale = camera.projectionMatrix.elements[5];
      for (let i = 0; i < fps / 2; i++)
        updateFieldOfView(camera, 1 / fps, true, 1);
      expect(camera.fov).toBeCloseTo(70.2 - 5.2 * Math.exp(-2.5), 8);
      for (let i = 0; i < fps; i++) updateFieldOfView(camera, 1 / fps, true, 2);
      expect(camera.projectionMatrix.elements[5]).toBeCloseTo(2 * baseScale, 8);
      for (let i = 0; i < fps; i++)
        updateFieldOfView(camera, 1 / fps, false, 1);
      expect(camera.fov).toBe(BASE_FOV);
    },
  );
});

it("uses the selected vertical field of view for idle, sprint and optical zoom", () => {
  const saved = gameConfig.fov;
  try {
    gameConfig.fov = 84;
    const camera = new PerspectiveCamera(BASE_FOV);
    updateFieldOfView(camera, 5, false, 1);
    expect(camera.fov).toBe(84);
    const scale = camera.projectionMatrix.elements[5];
    updateFieldOfView(camera, 5, true, 1);
    expect(camera.fov).toBeCloseTo(84 * 1.08);
    updateFieldOfView(camera, 5, true, 2);
    expect(camera.projectionMatrix.elements[5]).toBeCloseTo(2 * scale);
  } finally {
    gameConfig.fov = saved;
  }
});
