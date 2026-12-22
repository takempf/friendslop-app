import type {
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  Scene,
} from "three";
import { gameConfig } from "@/config";
import { DAY_MS, Daylight } from "@/world/environment/sky/Daylight";
import type { Weather } from "@/world/environment/weather/Weather";
import { createRoomLights } from "@/world/summit/lighting/roomLights";
import type { EnvironmentShot, RouteFrame } from "./route";

const noon = DAY_MS / 4;
// Leave half a second after the eighth scheduled strike for the afterglow.
const epochs: Record<EnvironmentShot, number> = {
  partly: noon,
  overcast: noon,
  fog: noon,
  rain: noon,
  storm: 248_000 - 5500,
  snow: noon,
  lights: DAY_MS * 0.75,
  daylight: DAY_MS * 0.375,
};

function isEnvironment(shot: string): shot is EnvironmentShot {
  return Object.hasOwn(epochs, shot);
}

export class EnvironmentReplay {
  readonly sky: Daylight;
  readonly lighting = createRoomLights();
  readonly checks = {
    partly: false,
    overcast: false,
    fog: false,
    rain: false,
    clear: false,
    front: false,
    storm: false,
    lightning: false,
    snow: false,
    lightsOff: false,
    warm: false,
    color: false,
    restored: false,
    sunset: false,
    moonlight: false,
    sunrise: false,
    morning: false,
  };

  constructor(weather?: Weather) {
    this.sky = new Daylight(weather);
  }

  // Only the sky clock jumps at a cut. Physics and input advance continuously.
  // Warm the views without carrying manual overrides into the gameplay pass.
  prepare({ shot, time, warmup }: RouteFrame) {
    if (!isEnvironment(shot)) return;
    const epoch = epochs[shot] + time * 1000;
    if (warmup) return epoch;
    const { weather, clock } = this.sky;
    if (time === 0) {
      // Arrive after the ground has settled, then play the storm front live.
      weather.update(epoch - 15_000);
      weather.select(
        shot === "storm" || shot === "lights" || shot === "daylight"
          ? "clear"
          : shot,
      );
      if (shot === "storm") {
        weather.update(epoch);
        weather.select("storm");
      }
    }
    if (shot === "daylight" && (time === 0 || time === 2)) {
      clock.update(epoch);
      clock.seek(time === 0 ? 23 * 60 : 9 * 60);
    }
    if (shot === "lights") {
      const { court } = this.lighting;
      if (time === 0.25) court.set({ ...court.settings, on: false });
      if (time === 0.75) court.set({ ...court.settings, on: true, warmth: 1 });
      if (time === 1.5) court.set({ ...court.settings, mode: "color" });
      if (time === 2.25)
        court.set({ ...court.settings, mode: "white", warmth: 0.5 });
    }
    return epoch;
  }

  observe({ shot, time, last, warmup }: RouteFrame, scene: Scene) {
    if (warmup || !isEnvironment(shot)) return;
    const { weather, sun, moon, night } = this.sky;
    const w = weather.current;
    const r = this.checks;
    const particles = gameConfig.effects !== "off";
    if (shot === "lights") {
      const { tint } = this.lighting.court;
      r.lightsOff ||= tint.r + tint.g + tint.b === 0;
      r.warm ||= tint.r > tint.b * 2;
      r.color ||= tint.b > tint.r * 2;
      r.restored ||= last && tint.r === 1 && tint.g === 1 && tint.b === 1;
    }
    if (shot === "daylight") {
      r.sunset ||= time < 2 && night > 0 && night < 1;
      r.moonlight ||= night === 1 && moon.y > 0 && this.sky.intensity > 0;
      r.sunrise ||= time >= 2 && night > 0 && night < 1;
      r.morning ||=
        time >= 3.5 &&
        this.sky.clock.target === null &&
        sun.y > 0.5 &&
        this.sky.intensity > 2;
    }
    if (shot === "storm") {
      r.clear ||= w.cover === 0 && w.rain === 0;
      r.front ||= w.rain > 0 && w.rain < 1;
      r.lightning ||= weather.sky.z > 0;
    }
    if (!last || shot === "lights") return;
    // Check that the camera actually exposed the landscape. Its parent
    // can hide both batches even when individual meshes remain visible.
    const zone = shot === "rain" ? "atrium" : "court";
    const local = scene.getObjectByName(zone + ":precipitation") as
      Mesh<InstancedBufferGeometry> | undefined;
    if (!local?.parent?.visible) throw Error(`Exterior hidden during ${shot}.`);
    if (shot === "partly") r.partly = w.cover > 0 && w.cover < 0.5;
    if (shot === "overcast") r.overcast = w.cover > 0.8 && !w.rain;
    if (shot === "fog") r.fog = w.mist === 1 && !w.rain;
    if (shot !== "rain" && shot !== "snow" && shot !== "storm") return;

    const sheets = scene.getObjectByName("rain:sheets") as InstancedMesh;
    const visible =
      (local.visible && local.geometry.instanceCount > 0) === particles &&
      (sheets.visible && sheets.count > 0) === (particles && shot !== "snow");
    if (!visible) return;
    if (shot === "snow") r.snow = w.snow > 0 && w.dust > 0 && !w.rain;
    if (shot === "rain") r.rain = w.rain > 0 && w.wet > 0 && !w.storm;
    if (shot === "storm") r.storm = w.storm === 1 && w.rain === 1;
  }

  verify() {
    const flash = gameConfig.effects !== "off" && gameConfig.stormLightning;
    const missing = Object.entries(this.checks)
      .filter(([key, seen]) => (key === "lightning" ? seen !== flash : !seen))
      .map(([key]) => key);
    if (missing.length)
      throw Error(
        `Incomplete environment in benchmark. Check ${missing.join(", ")}.`,
      );
    return this.checks;
  }
}
