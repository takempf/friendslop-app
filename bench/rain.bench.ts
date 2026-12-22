import { OrthographicCamera, Scene, WebGLRenderer } from "three";
import { expect, test, vi } from "vitest";
import { Daylight } from "@/world/environment/sky/Daylight";
import { Weather } from "@/world/environment/weather/Weather";
import { createPrecipitation } from "@/world/environment/weather/precipitation";
import { facilityView } from "@/world/summit/architecture/visibility";
import { offscreen } from "./native";

test("rendered 2–5 mm raindrops fall at terminal velocity over one second", async () => {
  const size = 512;
  const { gl, canvas } = await offscreen(size, size);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  const sky = new Daylight(new Weather(4, "rain"));
  const rain = createPrecipitation(sky);
  const scene = new Scene();
  const court = rain.meshes.find((m) => m.name === "court:precipitation")!;
  scene.add(court);
  // Use a fixed number of pixels per metre as wind carries the drop away.
  const camera = new OrthographicCamera(-3, 3, 6, -6, 0.1, 100);
  camera.position.set(6, 4, 12.5);
  camera.lookAt(6, 4, 20);
  const pixels = new Uint8Array(size * size * 4);
  const { geometry } = court;
  const seed = geometry.getAttribute("seed");
  function height(time: number, band: number) {
    sky.update(time);
    rain.update(facilityView(camera), "medium");
    geometry.instanceCount = 1;
    // Start at y = 8.5 m. Sample the midpoint of each size band.
    seed.setXYZW(
      0,
      0.5 - 2 / 64,
      (32 + 8.5) / 64,
      0.5,
      (3 + (band + 0.5) / 4) / 27,
    );
    seed.needsUpdate = true;
    renderer.render(scene, camera);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let sum = 0,
      weight = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      sum += Math.floor(i / (4 * size)) * pixels[i];
      weight += pixels[i];
    }
    expect(weight).toBeGreaterThan(0);
    return (sum / weight) * (12 / size);
  }
  try {
    for (const [band, metres] of [6.55, 7.95, 8.72, 9.14].entries()) {
      expect(height(0, band) - height(1000, band)).toBeCloseTo(metres, 1);
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    rain.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
