import { randomStream } from "@/world/summit/architecture/geometry";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  type InstancedBufferAttribute,
  Matrix4,
  PerspectiveCamera,
} from "three";
import { facilityView, windows } from "@/world/summit/architecture/visibility";
import { DAY_MS, Daylight } from "../sky/Daylight";
import { windowZ } from "../terrain/grid";
import { blockSeconds, Weather, weatherModes } from "./Weather";
import { createPrecipitation } from "./precipitation";

const block = blockSeconds * 1000;
function sample(w: Weather, at: number) {
  w.update(at);
  return {
    condition: w.condition,
    ...w.current,
    motion: w.motion.toArray(),
    rainTravel: w.rainTravel.toArray(),
    clouds: w.clouds.toArray(),
    sky: w.sky.toArray(),
    air: w.air.toArray(),
    surface: w.surface.toArray(),
  };
}

it("reconstructs each front from its timestamp after late joins, skips and different frame rates", () => {
  const a = new Weather(),
    b = new Weather(),
    c = new Weather(987);
  const seen = new Set<string>();
  for (let i = 0; i < 16; i++) {
    const t = i * block + 111000;
    for (let j = 0; j < 60; j++) a.update(t - 1000 + (j * 1000) / 60);
    for (let j = 0; j < 30; j++) b.update(t - 1000 + (j * 1000) / 30);
    expect(sample(a, t)).toEqual(sample(b, t));
    seen.add(a.condition);
    expect(sample(a, t + 1_800_000_000_000)).toEqual(
      sample(new Weather(), t + 1_800_000_000_000),
    );
  }
  expect(seen).toEqual(new Set(weatherModes.slice(1)));
  expect(sample(a, block)).not.toEqual(sample(c, block));
});

it("keeps the cloud deck, wind travel and ground continuous across blocks and both orbits", () => {
  const w = new Weather();
  for (const t of [
    0,
    DAY_MS,
    12 * DAY_MS,
    ...Array.from({ length: 96 }, (_, i) => (i + 1) * block),
  ]) {
    const before = sample(w, t - 1),
      after = sample(w, t + 1);
    const delta = (after.air[3] - before.air[3] + 69120) % 69120;
    expect(delta).toBeCloseTo(0.002 * after.wind, 4);
    for (const key of [
      "cover",
      "veil",
      "rain",
      "snow",
      "wet",
      "dust",
      "mist",
    ] as const)
      expect(before[key]).toBeCloseTo(after[key], 4);
  }
});

it("closes the sky before a storm, then leaves wet slopes and mist after the shower", () => {
  const w = new Weather(7, "clear");
  w.update(30000);
  w.select("storm");
  const approach = sample(w, 32200);
  expect(approach.cover).toBeGreaterThan(0.65);
  expect(approach.veil).toBeGreaterThan(0);
  expect(approach.rain).toBe(0);
  const rain = sample(w, 33200);
  expect(rain.rain).toBeGreaterThan(0);
  expect(rain.storm).toBe(0);
  expect(sample(w, 42000)).toMatchObject({ storm: 1, rain: 1, wet: 1 });
  w.select("clear");
  const clearing = sample(w, 47000);
  expect(clearing).toMatchObject({ rain: 0, cover: 0 });
  expect(clearing.wet).toBeGreaterThan(0);
  expect(clearing.mist).toBeGreaterThan(0);
  expect(sample(w, 59000)).toMatchObject({ rain: 0, wet: 0, mist: 0 });
});

it("cools before snow, accumulates on ledges and thaws gradually", () => {
  const w = new Weather(7, "clear");
  w.update(0);
  w.select("snow");
  expect(sample(w, 2750).temperature).toBeLessThan(0);
  expect(sample(w, 2750).snow).toBe(0);
  const shower = sample(w, 5000);
  expect(shower.snow).toBeGreaterThan(shower.dust);
  expect(shower.rain).toBe(0);
  const peak = sample(w, 16000);
  w.select("clear");
  const thaw = sample(w, 21000);
  expect(thaw.snow).toBe(0);
  expect(thaw.dust).toBeGreaterThan(0);
  expect(thaw.dust).toBeLessThan(peak.dust);
  expect(sample(w, 31000).dust).toBe(0);
});

it("retargets from the current conditions and shares just the latest change, including Auto", () => {
  const host = new Weather(),
    now = 1_800_000_000_000;
  host.update(now);
  host.select("storm");
  const halfway = sample(host, now + 3500);
  const change = host.select("snow");
  const peer = new Weather();
  peer.receive(JSON.parse(JSON.stringify(change)));
  peer.receive({ ...change, mode: "invalid" });
  peer.receive({
    ...change,
    from: { ...change.from, rain: NaN },
    mode: "clear",
  });
  peer.receive({ ...change, start: Infinity, mode: "fog" });
  expect(sample(host, now + 3500)).toEqual({ ...halfway, condition: "snow" });
  for (const dt of [3500, 4800, 20000, 90000])
    expect(sample(peer, now + dt)).toEqual(sample(host, now + dt));
  const before = host.clouds.w;
  const auto = host.select("auto");
  peer.receive(auto);
  host.update(now + 90000);
  expect(host.clouds.w).toBeCloseTo(before, 8);
  for (const dt of [90500, 110000, DAY_MS * 8]) {
    expect(sample(peer, now + dt)).toEqual(sample(host, now + dt));
    if (dt > 100000) {
      const fresh = new Weather();
      fresh.update(now + dt);
      expect(host.current).toEqual(fresh.current);
    }
  }
});

it.each([30, 60, 120])(
  "flashes instantly and fades out within 160 ms at %i Hz",
  (hz) => {
    const storm = new Weather(0, "storm");
    const strike = 31_000 * 8;
    function brightness(ms: number) {
      storm.update(strike + ms);
      return storm.sky.z;
    }
    expect(brightness(-1)).toBe(0);
    const frames = Array.from({ length: Math.ceil(hz / 5) }, (_, i) =>
      brightness((i * 1000) / hz),
    );
    expect(frames[0]).toBe(1);
    expect(frames.filter((f) => f === 1)).toHaveLength(hz === 120 ? 2 : 1);
    for (let i = 1; i < frames.length; i++)
      expect(frames[i]).toBeLessThanOrEqual(frames[i - 1]);
    expect(brightness(88)).toBeCloseTo(0.125);
    expect(brightness(160)).toBe(0);
    expect(brightness(300)).toBe(0);
  },
);

it("preserves clear daylight, suppresses glare in storms and keeps the local flash preference independent", () => {
  const clear = new Daylight(new Weather(0, "clear")),
    storm = new Daylight(new Weather(0, "storm"));
  clear.update(DAY_MS / 4);
  storm.update(DAY_MS / 4);
  expect(clear.intensity).toBeCloseTo(2.4);
  expect(clear.ambient).toBeCloseTo(1.68);
  expect(storm.intensity).toBeLessThan(0.05);
  expect(storm.fog.density).toBe(clear.fog.density);
  expect(storm.weather.sky.x).toBe(1);
  const t = 31_000 * 8;
  storm.update(t);
  expect(storm.weather.sky.z).toBe(1);
  const light = storm.intensity;
  storm.update(t, false);
  expect(storm.weather.sky.z).toBe(0);
  expect(storm.intensity).toBe(light);
  storm.clock.seek(0);
  storm.update(t + 1500);
  expect(storm.weather.current.rain).toBe(1);
  expect(storm.sun.y).toBeCloseTo(-0.8);
});

it.each([30, 60, 120])(
  "keeps physical rain speed across clock and volume wraps at %i Hz",
  (hz) => {
    const sky = new Daylight(new Weather(4, "rain"));
    const rain = createPrecipitation(sky);
    onTestFinished(() => rain.dispose());
    const { rainTravel } = sky.weather;
    for (const mesh of [...rain.meshes, rain.sheets])
      expect(mesh.material.uniforms.rainTravel.value).toBe(rainTravel);
    const start = 1_800_000_000_000 - 500;
    const expected = [6.548, 7.947, 8.716, 9.137];
    sky.update(start);
    sky.clock.seek(23 * 60);
    const previous = rainTravel.clone();
    for (let frame = 1; frame <= hz; frame++) {
      sky.update(start + (frame * 1000) / hz);
      for (const [i, speed] of expected.entries()) {
        const distance =
          (rainTravel.getComponent(i) - previous.getComponent(i) + 64) % 64;
        expect(distance * hz).toBeCloseTo(speed, 2);
      }
      previous.copy(rainTravel);
    }
  },
);

it("lights transparent rain with the current sun or moon and fades the sheen on a moonless night", () => {
  const sky = new Daylight(new Weather(4, "rain"));
  const rain = createPrecipitation(sky);
  onTestFinished(() => rain.dispose());
  const { sourceDirection, rainLight, horizon } =
    rain.meshes[0].material.uniforms;
  sky.update(DAY_MS * 0.25);
  expect(sourceDirection.value).toEqual(sky.sun);
  expect(rainLight.value).toBe(sky.rainLight);
  expect(horizon.value).toBe(sky.fog.color);
  expect(rain.sheets.material.uniforms.rainLight.value).toBe(sky.rainLight);
  const noon = sky.rainLight.clone();
  expect(noon.r).toBeGreaterThan(0);
  sky.update(DAY_MS * 0.48);
  expect(sourceDirection.value).toEqual(sky.sun);
  expect(sky.rainLight.b / sky.rainLight.r).toBeLessThan(noon.b / noon.r);
  sky.update(DAY_MS * 0.75);
  expect(sourceDirection.value).toEqual(sky.moon);
  expect(sky.rainLight.b).toBeGreaterThan(sky.rainLight.r);
  expect(sky.rainLight.b).toBeLessThan(noon.b);
  sky.update(DAY_MS * 6.75);
  expect(sky.moon.y).toBeLessThan(0);
  expect(sky.rainLight.toArray()).toEqual([0, 0, 0]);
});

it("bounds precipitation to the visible exterior, shares buffers and drops the draw on dry or off settings", () => {
  const w = new Weather(4, "storm");
  w.update(10000);
  const rain = createPrecipitation(new Daylight(w));
  const sheets = rain.sheets;
  const tile = sheets.material.uniforms.tile.value;
  const tileDisposed = vi.fn();
  tile.addEventListener("dispose", tileDisposed);
  const disposed = vi.fn();
  rain.meshes[0].geometry.addEventListener("dispose", disposed);
  onTestFinished(() => {
    rain.dispose();
    expect(disposed).toHaveBeenCalledOnce();
    expect(tileDisposed).toHaveBeenCalledOnce();
  });
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2600);
  const visible = () => rain.meshes.filter((m) => m.visible).map((m) => m.name);
  for (const [i, { zone, box }] of windows.entries()) {
    const mesh = rain.meshes[i];
    const { origin, span } = mesh.material.uniforms;
    const axis = zone === "court" ? "z" : "x";
    expect(origin.value[axis]).toBe(box.max[axis]);
    if (zone === "atrium")
      expect(origin.value.z + span.value.z).toBeCloseTo(box.max.z);
    expect(mesh.renderOrder).toBeLessThan(0);
    expect(mesh.material.depthTest).toBe(true);
    expect(mesh.material.depthWrite).toBe(false);
    expect(mesh.geometry).toBe(rain.meshes[0].geometry);
  }
  camera.position.set(6, 1.8, 11);
  camera.lookAt(6, 2, 50);
  rain.update(facilityView(camera), "high");
  expect(visible()).toEqual(["court:precipitation"]);
  expect(sheets.visible).toBe(true);
  expect(sheets.count).toBe(2);
  expect(sheets.renderOrder).toBeLessThan(rain.meshes[0].renderOrder);
  expect(sheets.material.depthTest).toBe(true);
  expect(sheets.material.depthWrite).toBe(false);
  const near = new Matrix4(),
    far = new Matrix4();
  sheets.getMatrixAt(0, far);
  sheets.getMatrixAt(1, near);
  expect(far.elements[0]).toBeGreaterThan(near.elements[0]);
  // Court looks along +Z. The sheet starts about 100 m beyond the glass.
  expect(near.elements[14] + near.elements[10] - windowZ).toBeCloseTo(100);
  const high = rain.meshes[0].geometry.instanceCount;
  camera.position.set(13, 1.8, -20);
  camera.lookAt(20, 2, -20);
  rain.update(facilityView(camera), "low");
  expect(visible()).toEqual(["atrium:precipitation"]);
  expect(sheets.count).toBe(1);
  const single = new Matrix4();
  sheets.getMatrixAt(0, single);
  expect(single).toEqual(near);
  expect(rain.meshes[0].geometry.instanceCount).toBeLessThan(high);
  rain.update(facilityView(camera), "off");
  expect(visible()).toEqual([]);
  expect(sheets.visible).toBe(false);
  camera.position.set(6, 1.8, -35);
  camera.lookAt(6, 2, -60);
  expect(facilityView(camera).exterior).toBe(false);
  rain.update(facilityView(camera), "high");
  expect(visible()).toEqual([]);
  expect(sheets.visible).toBe(false);
  camera.position.set(6, 1.8, 11);
  camera.lookAt(6, 2, 50);
  w.select("snow");
  w.update(16500);
  rain.update(facilityView(camera), "medium");
  expect(visible()).toEqual(["court:precipitation"]);
  expect(sheets.visible).toBe(false);
  w.select("clear");
  w.update(23000);
  rain.update(facilityView(camera), "medium");
  expect(visible()).toEqual([]);
  expect(sheets.visible).toBe(false);
});

it("submits exactly the original visible seeds in order, without uploads during steady precipitation", () => {
  const sky = new Daylight(new Weather(4, "rain"));
  const rain = createPrecipitation(sky);
  onTestFinished(() => rain.dispose());
  const camera = new PerspectiveCamera(65, 16 / 9, 0.1, 2600);
  camera.position.set(6, 1.8, 11);
  camera.lookAt(6, 2, 50);
  const view = facilityView(camera);
  const { geometry } = rain.meshes[0];
  const seed = geometry.getAttribute("seed") as InstancedBufferAttribute;
  const random = randomStream(369);
  const original = Float32Array.from({ length: 4 * 16800 }, random);
  let now = 0;
  for (const [quality, size] of [
    ["high", 16800],
    ["medium", 10400],
    ["low", 4800],
  ] as const) {
    for (const mode of ["rain", "snow"] as const) {
      sky.weather.select(mode);
      now += 20000;
      sky.update(now);
      rain.update(view, quality);
      const expected = original
        .slice(0, size * 4)
        .filter(
          (_, i) => original[i - (i % 4) + 3] >= 0.51 === (mode === "snow"),
        );
      expect(geometry.instanceCount).toBe(expected.length / 4);
      expect(seed.array.slice(0, expected.length)).toEqual(expected);
      const version = seed.version;
      now += 100;
      sky.update(now);
      rain.update(view, quality);
      expect(seed.version).toBe(version);
    }
    // New rain starts just before the last snow fades.
    sky.weather.select("rain");
    now += 2400;
    sky.update(now);
    rain.update(view, quality);
    expect(geometry.instanceCount).toBe(size);
    expect(seed.array.slice(0, size * 4)).toEqual(original.slice(0, size * 4));
  }
});
