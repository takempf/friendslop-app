import { Color, SRGBColorSpace } from "three";
import type { SessionRecord } from "@/engine/networking/ISharedWorld";

export type LightSettings = {
  on: boolean;
  mode: "white" | "color";
  warmth: number;
  hue: number;
  saturation: number;
};

const defaults: LightSettings = {
  on: true,
  mode: "white",
  warmth: 0.5,
  hue: 0.59,
  saturation: 0.75,
};

const unit = (n: unknown): n is number =>
  typeof n === "number" && n >= 0 && n <= 1;

export function lightColor(settings: LightSettings) {
  const { mode, warmth, hue, saturation } = settings;
  const color = new Color();
  if (mode === "color")
    return color.setHSL(hue, 1, 1 - saturation / 2, SRGBColorSpace);

  if (warmth === 0.5) return color;
  // Interpolate in display space so the picker matches the actual emitter.
  const amount = Math.abs(warmth * 2 - 1);
  return color
    .setHex(warmth < 0.5 ? 0xa4ceff : 0xffad60)
    .convertLinearToSRGB()
    .lerp(white, 1 - amount)
    .convertSRGBToLinear();
}

const white = new Color();
const panel = new Color(0xf8fbff);
const strip = new Color(0xfff8e8);
const fadeSeconds = 0.2;

export class RoomLight {
  settings = { ...defaults };
  private target = new Color();
  private remaining = 0;
  // Materials and uniforms keep these references across edits.
  readonly tint = new Color();
  readonly diffuser = panel.clone();
  readonly strip = strip.clone();

  set(settings: LightSettings) {
    const wasOn = this.settings.on;
    this.settings = settings;
    if (!settings.on) {
      this.remaining = 0;
      this.tint.set(0);
      this.diffuser.set(0x424750);
      this.strip.set(0x24262b);
      return;
    }

    const target = lightColor(settings);
    // A shared record can echo the local preview on release.
    if (wasOn && this.target.equals(target)) return;
    this.target = target;
    if (wasOn) {
      this.remaining = fadeSeconds;
      return;
    }
    this.tint.copy(target);
    this.updateEmitters();
  }

  update(dt: number) {
    if (this.remaining <= 0 || dt <= 0) return;
    // Interpolate in linear light from the current frame, even mid-drag.
    if (dt >= this.remaining) this.tint.copy(this.target);
    else this.tint.lerp(this.target, dt / this.remaining);
    this.remaining = Math.max(0, this.remaining - dt);
    this.updateEmitters();
  }

  private updateEmitters() {
    this.diffuser.copy(panel).multiply(this.tint);
    this.strip.copy(strip).multiply(this.tint);
  }

  receive({ on, mode, warmth, hue, saturation }: SessionRecord) {
    if (
      typeof on !== "boolean" ||
      (mode !== "white" && mode !== "color") ||
      !unit(warmth) ||
      !unit(hue) ||
      !unit(saturation)
    )
      return;
    this.set({ on, mode, warmth, hue, saturation });
  }
}

export type RoomLights = ReturnType<typeof createRoomLights>;
export function createRoomLights() {
  const court = new RoomLight(),
    atrium = new RoomLight(),
    range = new RoomLight(),
    lab = new RoomLight();
  // Uniform order in windowLight.ts, shared by all standard materials.
  const lights = [court, atrium, range, lab];
  return {
    court,
    atrium,
    range,
    lab,
    tints: lights.map((light) => light.tint),
    update(dt: number) {
      for (const light of lights) light.update(dt);
    },
  };
}
