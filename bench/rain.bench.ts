import {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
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
  function height(time: number, band: number, near: boolean) {
    sky.update(time);
    rain.update(facilityView(camera), "medium");
    geometry.instanceCount = 1;
    // Start at y = 8.5 m in each volume. Sample the midpoint of each size band.
    const u = court.material.uniforms;
    const origin = near ? u.nearOrigin.value : u.origin.value;
    const span = near ? u.nearSpan.value : u.span.value;
    seed.setXYZW(
      0,
      0.5 - 2 / 64,
      (8.5 - origin.y) / span.y,
      0.5,
      ((near ? 3 : 12) + (band + 0.5) / 4) / 27,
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
      for (const near of [true, false])
        expect(height(0, band, near) - height(1000, band, near)).toBeCloseTo(
          metres,
          1,
        );
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    rain.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});

test("rain detail changes between consecutive frames through both windows", async () => {
  const width = 960,
    height = 540;
  const { gl, canvas } = await offscreen(width, height);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setClearColor(0x5e656e);
  const camera = new PerspectiveCamera(65, width / height, 0.1, 2600);
  const scene = new Scene();
  const sky = new Daylight(new Weather(4, "rain"));
  const rain = createPrecipitation(sky);
  scene.add(...rain.meshes, rain.sheets);
  const first = new Uint8Array(width * height * 4);
  const next = new Uint8Array(first.length);

  function render(time: number, pixels: Uint8Array) {
    sky.update(time);
    rain.update(facilityView(camera), "medium");
    renderer.render(scene, camera);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }
  // Compare changes in brightness after one frame and after a quarter
  // second. Slow, oversized trails stay almost identical between frames.
  function change(time: number) {
    render(time, next);
    let sum = 0;
    for (let i = 1; i < first.length; i += 4) sum += (first[i] - next[i]) ** 2;
    return sum / (width * height);
  }
  try {
    for (const [view, x, z, tx, tz] of [
      ["midcourt", 6, 1.6, 6, 40],
      ["court window", 6, 12, 6, 42],
      ["atrium", 13, -20, 45, -20],
    ] as const) {
      camera.position.set(x, 1.83, z);
      camera.lookAt(tx, 1.83, tz);
      let frame = 0,
        quarter = 0;
      for (const time of [240_000, 240_500, 241_000]) {
        render(time, first);
        frame += change(time + 1000 / 60);
        quarter += change(time + 250);
      }
      expect(quarter, view).toBeGreaterThan(0);
      expect(frame / quarter, view).toBeGreaterThan(0.75);
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    rain.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
