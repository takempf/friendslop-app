import { PerspectiveCamera, Scene } from "three";
import { expect, it, onTestFinished } from "vitest";
import { gameConfig } from "@/config";
import { createPrecipitation } from "@/world/environment/weather/precipitation";
import { facilityView } from "@/world/summit/architecture/visibility";
import { Replay } from "./replay";
import { budgetMs, environmentScenes, route } from "./route";

it.each([
  ["medium", true, 1],
  ["low", false, 361],
  ["off", true, 720],
] as const)(
  "runs every environment change with %s effects and lightning %s",
  (effects, lightning, frames) => {
    const previous = {
      effects: gameConfig.effects,
      stormLightning: gameConfig.stormLightning,
    };
    Object.assign(gameConfig, { effects, stormLightning: lightning });
    const camera = new PerspectiveCamera(65, 16 / 9, 0.1, 2600);
    const scene = new Scene();
    const run = new Replay();
    const { sky, lighting } = run.environment;
    const particles = createPrecipitation(sky);
    scene.add(...particles.meshes, particles.sheets);
    onTestFinished(() => {
      particles.dispose();
      Object.assign(gameConfig, previous);
    });

    for (const frame of route(frames, environmentScenes)) {
      run.prepare(camera, frame);
      sky.update(run.skyTime(), lightning && effects !== "off");
      lighting.update(budgetMs / 1000);
      const view = facilityView(camera);
      particles.update(view, effects);
      run.environment.observe(frame, scene);
      if (frame.warmup && frame.last) {
        expect(sky.weather.mode).toBe("auto");
        expect(sky.clock.target).toBeNull();
        expect(() => run.environment.verify()).toThrow(/rain.*storm.*snow/);
      }
    }
    const checks = run.environment.verify();
    expect(checks.lightning).toBe(lightning && effects !== "off");
    expect(lighting.court.tint.getHex()).toBe(0xffffff);
    expect(sky.clock.target).toBeNull();
    checks.snow = false;
    expect(() => run.environment.verify()).toThrow(/snow/);
  },
);
