import { MathUtils, Vector4 } from "three";

const { lerp, smoothstep, euclideanModulo: mod } = MathUtils;
export const weatherModes = [
  "auto",
  "clear",
  "partly",
  "overcast",
  "fog",
  "rain",
  "storm",
  "snow",
] as const;
export type WeatherMode = (typeof weatherModes)[number];
type Condition = Exclude<WeatherMode, "auto">;
export function isWeatherMode(value: unknown): value is WeatherMode {
  return weatherModes.some((mode) => mode === value);
}

// Cloud fraction, low-lying mist, extinction across the basin, wind (m/s),
// air temperature (°C) and precipitation intensity. Dry air can still be foggy.
function pattern(
  cover: number,
  mist: number,
  veil: number,
  wind: number,
  temperature: number,
  precipitation = 0,
  storm = 0,
) {
  const snow = precipitation * (1 - smoothstep(temperature, -1, 2));
  const rain = precipitation - snow;
  return {
    cover,
    mist,
    veil,
    wind,
    temperature,
    rain,
    snow,
    storm,
    wet: Math.min(1, rain * 1.6),
    dust: snow,
  };
}
const presets = {
  clear: pattern(0, 0, 0, 2.4, 14),
  partly: pattern(0.4, 0.09, 0.045, 5, 11),
  overcast: pattern(0.84, 0.18, 0.19, 6, 6),
  fog: pattern(0.52, 1, 0.28, 1.4, 4),
  rain: pattern(0.91, 0.38, 0.52, 7.5, 6, 0.64),
  storm: pattern(1, 0.51, 0.92, 14, 5, 1, 1),
  snow: pattern(0.94, 0.37, 0.4, 3.4, -4, 0.87),
};
type Conditions = ReturnType<typeof pattern>;
type Change = {
  start: number;
  mode: WeatherMode;
  from: Conditions;
  distance: number;
};
const keys = Object.keys(presets.clear) as (keyof Conditions)[];
function valid(value: unknown): value is Conditions {
  if (!value || typeof value !== "object") return false;
  const data = value as Conditions;
  return keys.every((k) => {
    const v = data[k];
    return (
      Number.isFinite(v) &&
      (k === "temperature"
        ? v >= -10 && v <= 25
        : v >= 0 && v <= (k === "wind" ? 16 : 1))
    );
  });
}

export const blockSeconds = 211;
const blendSeconds = 70,
  manualSeconds = 5;
// One shuffled bag gives every condition a turn without long runs of storms.
// The front period is independent of both the solar and the lunar period.
const bag: Condition[] = [
  "clear",
  "partly",
  "clear",
  "overcast",
  "partly",
  "fog",
  "rain",
  "partly",
  "snow",
  "clear",
  "rain",
  "overcast",
  "partly",
  "storm",
  "clear",
  "snow",
];
function schedule(seed: number) {
  const sequence: Condition[] = [];
  let state = seed;
  for (let i = 0; i < 6; i++) {
    const left = [...bag];
    while (left.length) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      let index = Math.floor((state / 2 ** 32) * left.length);
      const other = left.findIndex((k) => k !== sequence.at(-1));
      if (left[index] === sequence.at(-1) && other >= 0) index = other;
      sequence.push(left.splice(index, 1)[0]);
    }
  }
  return sequence;
}

// Integral of the smoothstep wind blend. Sampling the antiderivative avoids
// both frame-rate dependence and the jump caused by multiplying age by speed.
function travel(age: number, from: number, to: number, duration: number) {
  const t = Math.min(age / duration, 1);
  return (
    from * age +
    (to - from) *
      (duration * t * t * t * (1 - 0.5 * t) + Math.max(0, age - duration))
  );
}

function blend(out: Conditions, a: Conditions, b: Conditions, t: number) {
  const front = smoothstep(t, 0, 1);
  // The ridge fades first. Rain builds under a closed deck and finishes
  // early enough for a break in the cloud while the ground is still wet.
  const cloud =
    b.cover > a.cover ? smoothstep(t, 0, 0.69) : smoothstep(t, 0.26, 1);
  out.cover = lerp(a.cover, b.cover, cloud);
  out.wind = lerp(a.wind, b.wind, front);
  out.temperature = lerp(a.temperature, b.temperature, cloud);
  out.veil = lerp(a.veil, b.veil, front);
  out.mist = lerp(a.mist, b.mist, smoothstep(t, 0, b.mist < a.mist ? 1.85 : 1));
  const rain =
    b.rain > a.rain ? smoothstep(t, 0.45, 1) : smoothstep(t, 0, 0.52);
  const snow =
    b.snow > a.snow ? smoothstep(t, 0.55, 1) : smoothstep(t, 0, 0.52);
  out.rain = lerp(a.rain, b.rain, rain);
  out.snow = lerp(a.snow, b.snow, snow);
  out.storm = lerp(
    a.storm,
    b.storm,
    b.storm > a.storm ? smoothstep(t, 0.68, 1) : smoothstep(t, 0, 0.36),
  );
  out.wet = lerp(a.wet, b.wet, smoothstep(t, b.wet > a.wet ? 0.5 : 0.33, 1.72));
  out.dust = lerp(
    a.dust,
    b.dust,
    smoothstep(t, b.dust > a.dust ? 0.62 : 0.37, 2.75),
  );
}

// Whole repeats of the noise volume and the precipitation volumes.
const period = 69120;
// Atlas et al. (1973), terminal velocity in still air (m/s) for the
// four visible drop diameters in millimetres, smallest to largest.
export const rainSpeeds = [2, 3, 4, 5].map(
  (diameter) => 9.65 - 10.3 * Math.exp(-0.6 * diameter),
);
const strikeIntervalMs = 31_000;
const flashPeakMs = 16;
const flashFadeMs = 144;

export class Weather {
  private readonly fronts: Condition[];
  private readonly offsets = [0];
  private readonly forecast = { ...presets.clear };
  private change?: Change;
  private epoch = 0;
  private distance = 0;
  readonly current = { ...presets.clear };
  condition: Condition = "clear";
  // Stable references for shared uniforms, including R3F copies.
  readonly clouds = new Vector4(); // coverage, base height, density, wind offset
  readonly sky = new Vector4(); // opacity, storm strength, distant light, direction
  readonly air = new Vector4(); // extinction, mist, layer top, drift
  readonly surface = new Vector4(); // wetness, snow cover, wind, rain
  readonly motion = new Vector4(); // wrapped time, integrated wind, rain, snow
  readonly rainTravel = new Vector4(); // metres fallen, wrapped to the local volume

  constructor(seed = 8846, mode: WeatherMode = "auto") {
    this.fronts = schedule(seed);
    for (const [i, key] of this.fronts.entries()) {
      const previous = this.fronts.at(i - 1)!;
      this.offsets.push(
        this.offsets[i] +
          travel(
            blockSeconds,
            presets[previous].wind,
            presets[key].wind,
            blendSeconds,
          ),
      );
    }
    if (mode !== "auto")
      this.change = { start: 0, from: presets[mode], mode, distance: 0 };
  }
  get mode() {
    return this.change?.mode ?? "auto";
  }
  get changing() {
    return (
      !!this.change && this.epoch - this.change.start < manualSeconds * 1000
    );
  }
  select(mode: WeatherMode): Change {
    return (this.change = {
      start: this.epoch,
      from: { ...this.current },
      mode,
      distance: this.distance,
    });
  }
  receive({ start, mode, from, distance }: Record<string, unknown>) {
    if (
      typeof start === "number" &&
      Number.isFinite(start) &&
      typeof distance === "number" &&
      distance >= 0 &&
      distance < period &&
      isWeatherMode(mode) &&
      valid(from)
    ) {
      this.change = { start, mode, from: { ...from }, distance };
    }
  }

  private sample(epoch: number) {
    const seconds = epoch / 1000;
    const block = Math.floor(seconds / blockSeconds);
    const index = mod(block, this.fronts.length);
    const age = seconds - block * blockSeconds;
    const a = this.fronts.at(index - 1)!,
      b = this.fronts[index];
    this.condition = age < blendSeconds / 2 ? a : b;
    blend(this.forecast, presets[a], presets[b], age / blendSeconds);
    const cycles = Math.floor(block / this.fronts.length);
    return (
      cycles * this.offsets.at(-1)! +
      this.offsets[index] +
      travel(age, presets[a].wind, presets[b].wind, blendSeconds)
    );
  }

  update(epoch: number, lightning = true) {
    this.epoch = epoch;
    const change = this.change;
    const w = this.current;
    if (change) {
      const { mode, from, start, distance } = change;
      const age = Math.max(0, (epoch - start) / 1000);
      if (mode === "auto") {
        // Start the forecast from the current cloud position on release.
        const origin = this.sample(start);
        const speed = this.forecast.wind;
        const now = this.sample(epoch);
        this.distance = mod(
          distance +
            (now - origin) +
            travel(age, from.wind - speed, 0, manualSeconds),
          period,
        );
        blend(w, from, this.forecast, age / manualSeconds);
      } else {
        this.condition = mode;
        this.distance = mod(
          distance + travel(age, from.wind, presets[mode].wind, manualSeconds),
          period,
        );
        blend(w, from, presets[mode], age / manualSeconds);
      }
    } else {
      this.distance = mod(this.sample(epoch), period);
      Object.assign(w, this.forecast);
    }

    const time = mod(epoch, 64000) / 1000;
    const opacity = smoothstep(w.cover, 0.22, 0.88);
    const gust =
      0.83 +
      0.12 * Math.sin((time * Math.PI) / 4) +
      0.05 * Math.sin(time * Math.PI * 1.25);
    // Instant onset, about one full frame at 60 Hz, then a short afterglow.
    // Use the room clock so a late frame never stretches the flash.
    const ageMs = mod(epoch, strikeIntervalMs);
    const fade = MathUtils.clamp((ageMs - flashPeakMs) / flashFadeMs, 0, 1);
    const flash = lightning ? w.storm * (1 - fade) ** 3 : 0;
    this.sky.set(
      opacity,
      w.storm,
      flash,
      Math.sin(Math.floor(epoch / strikeIntervalMs) * 13.7) * 0.85,
    );
    this.clouds.set(
      w.cover,
      780 - 496 * w.cover,
      0.6 + w.cover,
      this.distance / 4320,
    );
    this.air.set(w.veil, w.mist, -58 + 117 * w.mist, this.distance);
    this.surface.set(w.wet, w.dust, (w.wind * gust) / 14, w.rain);
    this.motion.set(time, this.distance % 512, w.rain, w.snow);
    // Fractional speeds don't repeat on the snow clock. Wrap distance in
    // double precision before sending the small offsets to the GPU.
    for (let i = 0; i < rainSpeeds.length; i++)
      this.rainTravel.setComponent(i, mod((epoch / 1000) * rainSpeeds[i], 64));
  }
}
