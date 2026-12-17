import { PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { BASE_FOV, updateFieldOfView } from "./fieldOfView";

describe("player field of view", () => {
  it("keeps the idle projection still across uneven frame times", () => {
    const camera = new PerspectiveCamera(BASE_FOV);
    const update = vi.spyOn(camera, "updateProjectionMatrix");
    for (const fps of [120, 30, 60, 240, 15, 144, 60]) {
      updateFieldOfView(camera, 1 / fps, false, 1);
      expect(camera.fov).toBe(70);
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
      expect(camera.fov).toBeCloseTo(80.5 - 10.5 * Math.exp(-2.5), 8);
      for (let i = 0; i < fps; i++) updateFieldOfView(camera, 1 / fps, true, 2);
      expect(camera.projectionMatrix.elements[5]).toBeCloseTo(2 * baseScale, 8);
      for (let i = 0; i < fps; i++)
        updateFieldOfView(camera, 1 / fps, false, 1);
      expect(camera.fov).toBe(BASE_FOV);
    },
  );
});
