// @vitest-environment happy-dom
import { PerspectiveCamera } from "three";
import { expect, it, onTestFinished } from "vitest";
import { gameConfig } from "@/config";
import { GRAPHICS_DEFAULTS } from "@/engine/rendering/settings";
import {
  currentBenchmark,
  currentBenchmarkLink,
  readBenchmarkGraphics,
} from "./graphics";
import { Replay } from "./replay";
import { route } from "./route";

function open(path: string) {
  const previous = window.location.href;
  onTestFinished(() => history.replaceState(null, "", previous));
  history.replaceState(null, "", path);
}

it("uses the live adaptive height, original aspect and only graphics values from the menu", () => {
  const config = {
    ...GRAPHICS_DEFAULTS,
    brightness: 1.25,
    unrelated: "private",
  };
  const href = currentBenchmarkLink(config, {
    sceneHeight: 437,
    outputWidth: 800,
    outputHeight: 600,
  });
  expect(href).not.toContain("private");
  open(href);
  expect(currentBenchmark(GRAPHICS_DEFAULTS)).toEqual({
    sceneHeight: 437,
    width: 800,
    height: 600,
    settings: { ...GRAPHICS_DEFAULTS, brightness: 1.25 },
  });
});

it("resolves saved settings for a direct run and keeps the standard route separate", () => {
  open("?benchmark=current");
  const height = Math.floor(window.innerHeight * window.devicePixelRatio);
  expect(
    currentBenchmark({ ...GRAPHICS_DEFAULTS, resolutionMode: "native" }),
  ).toMatchObject({
    sceneHeight: height,
    height,
  });
  expect(
    currentBenchmark({
      ...GRAPHICS_DEFAULTS,
      resolutionMode: "scale",
      renderScale: 50,
      crtEnabled: true,
      renderHeight: 480,
    }),
  ).toMatchObject({
    sceneHeight: Math.round(height / 2),
    height: Math.min(height, Math.max(Math.round(height / 2), 480)),
  });
  history.replaceState(null, "", "?benchmark");
  expect(currentBenchmark(GRAPHICS_DEFAULTS)).toBeUndefined();
  history.replaceState(null, "", "?benchmark=menu&scene=360&output=480");
  expect(currentBenchmark(GRAPHICS_DEFAULTS)).toMatchObject({
    sceneHeight: 360,
    height: 480,
  });
});

it("accepts benchmark and timing exports and rejects unsafe or incomplete settings", () => {
  const report = {
    settings: GRAPHICS_DEFAULTS,
    width: 1280,
    height: 720,
    sceneHeight: 480,
  };
  expect(readBenchmarkGraphics(report)).toEqual(report);
  expect(
    readBenchmarkGraphics({
      ...report,
      graphics: GRAPHICS_DEFAULTS,
      settings: { mouseSensitivity: 0.5 },
    }),
  ).toEqual(report);
  for (const patch of [
    { width: Infinity },
    { height: 0 },
    { sceneHeight: 721 },
    { settings: { fov: 52 } },
    { settings: { ...GRAPHICS_DEFAULTS, cloudSteps: 1000 } },
  ])
    expect(() => readBenchmarkGraphics({ ...report, ...patch })).toThrow();
  expect(() => readBenchmarkGraphics(report, 900, 720)).toThrow();
});

it("applies the selected field of view before the first scripted shot", () => {
  const camera = new PerspectiveCamera(65);
  const previous = gameConfig.fov;
  onTestFinished(() => {
    gameConfig.fov = previous;
  });
  gameConfig.fov = 92;
  new Replay().prepare(camera, route().next().value!);
  expect(camera.fov).toBe(92);
  expect(camera.projectionMatrix.elements[5]).toBeCloseTo(
    1 / Math.tan((92 * Math.PI) / 360),
  );
});
