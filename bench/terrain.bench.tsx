import { useEffect } from "react";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRoot, extend, unmountComponentAtNode } from "@react-three/fiber";
import * as THREE from "three";
import { expect, test, vi } from "vitest";
import { Weather, weatherModes } from "@/world/environment/weather/Weather";
import { createWeatherDisplay } from "@/games/basketball/displays/weatherDisplay";
import { gameCamera } from "@/app/camera";
import { glazing } from "@/world/summit/architecture/visibility";
import { createArchitecture } from "@/world/summit/architecture/architecture";
import { createPanelLights } from "@/world/summit/lighting/panelLights";
import { makePalette } from "@/world/summit/materials/materials";
import { DAY_MS, Daylight } from "@/world/environment/sky/Daylight";
import { PartlyCloudySky } from "@/world/environment/sky/PartlyCloudySky";
import * as terrain from "@/world/environment/terrain/terrain";
import { offscreen } from "./native";

const review = process.env.WEATHER_REVIEW === "1";
const directory = review ? "media/weather" : "media/caldera";
const views = [
  ["Court", 6, 1.6, 6, 1.6, 40],
  ["Glass", 6, 12.6, 6, -4, 35],
  ["Cliff", 6, 12.6, 0, -13, 25],
  ["East end", 22, 12, 38, -8, 43],
  ["West end", -10, 12, -22, -8, 39],
  ["Atrium", 13, -20, 45, -1, -20],
] as const;

test("render the caldera from the court and gallery", async () => {
  const width = 1080,
    height = 608;
  const { gl, canvas } = await offscreen(width, height);
  const { createCanvas, ImageData } = createRequire(import.meta.url)(
    "../node_modules/.benchmark/node_modules/@napi-rs/canvas",
  );
  extend(THREE as unknown as Parameters<typeof extend>[0]);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.debug.onShaderError = (context, program, vs, fs) => {
    throw Error(
      [
        context.getProgramInfoLog(program),
        context.getShaderInfoLog(vs),
        context.getShaderInfoLog(fs),
      ].join("\n"),
    );
  };
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    gl: renderer,
    shadows: true,
    camera: gameCamera,
    size: { width, height, top: 0, left: 0 },
  });
  const palette = makePalette(),
    architecture = createArchitecture(palette);
  const panels = createPanelLights();
  const sky = new Daylight();
  const moon = new THREE.TextureLoader().load("moon.webp");
  const load = vi.spyOn(terrain, "createLandscape");
  const sheet = createCanvas(width * 2, height * 3),
    ctx = sheet.getContext("2d");
  const tile = createCanvas(width, height);
  const pixels = new Uint8ClampedArray(width * height * 4);
  mkdirSync(directory, { recursive: true });
  try {
    let frame = 0;

    let time = 0;
    // Wait for the low-resolution cloud pass to attach its render hook.
    let ready = false;
    function Ready() {
      useEffect(() => {
        ready = true;
      }, []);
      return null;
    }
    const store = root.render(
      <>
        <PartlyCloudySky
          time={() => time}
          sky={sky}
          casters={architecture.casters}
          moonSurface={moon}
        />
        {architecture.pieces.map(({ mesh }) => (
          <primitive key={mesh.uuid} object={mesh} />
        ))}
        <primitive object={panels.group} />
        <Ready />
      </>,
    );
    await vi.waitFor(() => expect(ready).toBe(true), { timeout: 10000 });
    const actual: ReturnType<typeof terrain.createLandscape> =
      load.mock.results[0].value;
    console.log(
      "Terrain and tree triangles",
      actual.forest.reduce(
        (total, t) => total + (t.count * t.geometry.index!.count) / 3,
        actual.terrain.index!.count / 3,
      ),
    );
    const state = store.getState();
    const display = createWeatherDisplay(sky.weather, () => {});
    const modes = review
      ? weatherModes.filter((m) => m !== "auto")
      : (["partly"] as const);
    for (const mode of modes) {
      const fixed = new Weather(8846, mode);
      fixed.update(0);
      sky.weather.receive(fixed.select(mode));
      const name = review ? mode : "broken-crescent";
      for (const light of review
        ? ["noon", "evening", "night"]
        : ["noon", "evening"]) {
        time =
          DAY_MS * (light === "noon" ? 0.25 : light === "night" ? 0.75 : 0.483);
        for (const [i, [label, x, z, tx, ty, tz]] of views.entries()) {
          state.camera.position.set(x, 1.83, z);
          state.camera.lookAt(tx, ty, tz);
          architecture.update(state.camera);
          panels.update(x, z);
          state.advance(++frame / 60, false);
          state.advance(++frame / 60, false);
          gl.readPixels(
            0,
            0,
            width,
            height,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            new Uint8Array(pixels.buffer),
          );
          expect(gl.getError()).toBe(gl.NO_ERROR);
          tile
            .getContext("2d")
            .putImageData(new ImageData(pixels, width, height), 0, 0);
          ctx.save();
          ctx.translate(width * (i % 2), height * (Math.floor(i / 2) + 1));
          ctx.scale(1, -1);
          ctx.drawImage(tile, 0, 0);
          ctx.restore();
          ctx.fillStyle = "white";
          ctx.font = "bold 20px sans-serif";
          ctx.fillText(
            label,
            width * (i % 2) + 16,
            height * Math.floor(i / 2) + 32,
          );
        }
        if (review && light === "noon" && mode === "storm") {
          display.update(0, null);
          writeFileSync(
            directory + "/panel.png",
            (
              display.map.image as HTMLCanvasElement & {
                toBuffer(format: string): Buffer;
              }
            ).toBuffer("image/png"),
          );
        }
        writeFileSync(
          directory + "/" + name + "-" + light + ".webp",
          sheet.toBuffer("image/webp", 92),
        );
      }
    }
    // The atrium particle volume and inner rain sheet both overlap the
    // range. At this angle we can see downrange and out the window at once.
    const { camera, scene } = state;
    camera.position.set(6, 1.83, -23);
    camera.lookAt(12, 3.5, -30);
    architecture.update(camera);
    panels.update(6, -23);
    const near = scene.getObjectByName("atrium:precipitation")!;
    const sheets = scene.getObjectByName("rain:sheets")!;
    const ray = new THREE.Raycaster(),
      ndc = new THREE.Vector2();
    const wet = new Uint8Array(pixels.buffer);
    const dry = new Uint8Array(pixels.length);
    for (const mode of ["storm", "snow"] as const) {
      const fixed = new Weather(8846, mode);
      fixed.update(0);
      sky.weather.receive(fixed.select(mode));
      time = DAY_MS * 0.75;
      state.advance(++frame / 60, false);
      expect(near.visible).toBe(true);
      expect(sheets.visible).toBe(mode === "storm");
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, wet);
      // Render the same instant without precipitation, preserving lighting,
      // haze and surface wetness. Only rays through glass may change.
      near.visible = sheets.visible = false;
      renderer.render(scene, camera);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, dry);
      expect(gl.getError()).toBe(gl.NO_ERROR);
      let inside = 0,
        outside = 0;
      for (let i = 0; i < width * height; i++) {
        const j = 4 * i;
        if (
          dry[j] === wet[j] &&
          dry[j + 1] === wet[j + 1] &&
          dry[j + 2] === wet[j + 2]
        )
          continue;
        ndc.set(
          (((i % width) + 0.5) / width) * 2 - 1,
          ((Math.floor(i / width) + 0.5) / height) * 2 - 1,
        );
        ray.setFromCamera(ndc, camera);
        if (glazing.some((box) => ray.ray.intersectsBox(box))) outside++;
        else inside++;
      }
      expect(inside, mode).toBe(0);
      expect(outside).toBeGreaterThan(0);
    }
    display.dispose();
  } finally {
    architecture.dispose();
    palette.dispose();
    moon.dispose();
    await new Promise<void>((done) =>
      unmountComponentAtNode(canvas, () => done()),
    );
    gl.destroy();
    vi.restoreAllMocks();
  }
});
