import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import type { RootState } from "@react-three/fiber";
import { expect } from "vitest";
import { Vector3 } from "three";
import { gameConfig } from "@/config";
import type { Replay } from "@/benchmark/replay";
import { DAY_MS } from "@/world/environment/sky/Daylight";
import type { Weather } from "@/world/environment/weather/Weather";

// Capture the mounted controls and the actual gameplay presentation, including
// post-processing. Run after the timed window route so readback costs stay out.
export function reviewWeather(state: RootState, run: Replay, weather: Weather) {
  const { createCanvas, ImageData } = createRequire(import.meta.url)(
    "../node_modules/.benchmark/node_modules/@napi-rs/canvas",
  );
  const dir = "media/weather";
  mkdirSync(dir, { recursive: true });
  const { scene, camera, gl: renderer } = state;
  const gl = renderer.getContext();
  const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
  const pixels = new Uint8Array(w * h * 4);
  const tile = createCanvas(w, h);
  const sheet = createCanvas(1920, 1620);
  const ctx = sheet.getContext("2d");
  const panel = scene
    .getObjectByName("Weather")!
    .getWorldPosition(new Vector3());
  const rain = scene.getObjectByName("court:precipitation")!;
  const sheets = scene.getObjectByName("rain:sheets")!;
  function frame(
    time: number,
    x: number,
    z: number,
    tx: number,
    ty: number,
    tz: number,
  ) {
    run.frame.skyTime = time;
    run.frame.seconds += 1 / 60;
    camera.position.set(x, 1.83, z);
    camera.lookAt(tx, ty, tz);
    state.advance(run.frame.seconds, false);
    expect(gl.getError()).toBe(gl.NO_ERROR);
  }
  function capture(label: string, index: number) {
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    tile
      .getContext("2d")
      .putImageData(
        new ImageData(new Uint8ClampedArray(pixels.buffer), w, h),
        0,
        0,
      );
    ctx.save();
    ctx.translate(960 * (index % 2), 540 * Math.floor(index / 2));
    ctx.save();
    ctx.translate(0, 540);
    ctx.scale(1, -1);
    ctx.drawImage(tile, 0, 0, 960, 540);
    ctx.restore();
    ctx.fillStyle = "rgba(6,11,18,.68)";
    ctx.font = "bold 22px sans-serif";
    ctx.fillRect(20, 18, ctx.measureText(label).width + 28, 40);
    ctx.fillStyle = "white";
    ctx.fillText(label, 34, 46);
    ctx.restore();
  }
  const start = DAY_MS / 4;
  weather.update(start - 20000);
  weather.select("clear");
  weather.update(start);
  weather.select("storm");
  for (const [i, ms] of [0, 1800, 2800, 3700, 4500, 6000].entries()) {
    frame(start + ms, 6, 10, 6, 1.2, 34);
    capture(
      [
        "Clear",
        "Clouds gathering",
        "First drops",
        "Rain",
        "Mounting wind",
        "Storm",
      ][i],
      i,
    );
  }
  writeFileSync(dir + "/front.webp", sheet.toBuffer("image/webp", 94));
  expect(rain.visible).toBe(true);
  expect(sheets.visible).toBe(true);
  frame(
    start + 8000,
    panel.x - 1.2,
    panel.z - 2.15,
    panel.x - 0.42,
    1.59,
    panel.z,
  );
  capture("Weather control", 0);
  const preview = createCanvas(w, h);
  const view = preview.getContext("2d");
  view.translate(0, h);
  view.scale(1, -1);
  view.drawImage(tile, 0, 0);
  writeFileSync(dir + "/court.webp", preview.toBuffer("image/webp", 95));
  frame(start + 8200, 6, 1.6, 6, 2, 24);
  capture("Court", 1);
  frame(start + 8500, 6, -41, 6, 2, -60);
  expect(rain.parent!.visible).toBe(false);
  capture("Range", 2);
  frame(start + 9000, 6, -15, 6, 2, 25);
  capture("Court entrance", 3);
  frame(start + 9200, 13, -20, 43, 1, -20);
  expect(scene.getObjectByName("atrium:precipitation")!.visible).toBe(true);
  capture("Atrium", 4);
  weather.select("snow");
  frame(start + 25000, 6, 12, 6, -2, 36);
  expect(sheets.visible).toBe(false);
  capture("Snow", 5);
  writeFileSync(dir + "/facility.webp", sheet.toBuffer("image/webp", 94));

  weather.select("rain");
  for (const [i, [label, phase]] of (
    [
      ["Noon", 0.25],
      ["Sunset", 0.483],
      ["Moonlight", 0.75],
    ] as const
  ).entries()) {
    const time = DAY_MS * (1 + phase);
    frame(time, 6, 12.6, 6, -4, 35);
    expect(sheets.visible).toBe(true);
    capture(label + " · Court", 2 * i);
    frame(time, 13, -20, 45, -1, -20);
    capture(label + " · Atrium", 2 * i + 1);
  }
  writeFileSync(dir + "/rain-light.webp", sheet.toBuffer("image/webp", 96));

  // A wet/dry cycle and changes in particle budget must reuse GPU resources.
  const effects = gameConfig.effects;
  const memory = () => ({
    ...renderer.info.memory,
    programs: renderer.info.programs!.length,
  });
  function cycle() {
    for (const mode of ["clear", "rain", "snow", "storm", "auto"] as const) {
      weather.select(mode);
      for (const quality of ["low", "high", "off", "medium"] as const) {
        gameConfig.effects = quality;
        frame(run.frame.skyTime + 6000, 6, 10, 6, 1.2, 34);
        if (quality === "off") expect(rain.visible).toBe(false);
        expect(sheets.visible).toBe(
          quality !== "off" && weather.current.rain > 0.001,
        );
      }
    }
  }
  try {
    // The star catalogue first allocates its geometry after sunset.
    frame(0.75 * DAY_MS, 6, 10, 6, 1.2, 34);
    cycle();
    const warm = memory();
    cycle();
    cycle();
    expect(memory()).toEqual(warm);
  } finally {
    gameConfig.effects = effects;
  }
}
