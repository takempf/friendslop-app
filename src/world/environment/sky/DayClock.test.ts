import { expect, it } from "vitest";
import { DAY_MS, Daylight } from "./Daylight";

it("eases from sunrise to noon, lands on the chosen time, and resumes the day", () => {
  const sky = new Daylight();
  const start = DAY_MS * 1_800_000;
  sky.update(start);
  expect(sky.clock.minutes).toBe(360);
  sky.clock.seek(720);
  expect(sky.clock.target).toBe(720);
  sky.update(start);
  expect(sky.sun.y).toBeCloseTo(0);
  sky.update(start + 750);
  expect(sky.clock.minutes).toBeCloseTo(540);
  expect(sky.sun.y).toBeCloseTo(0.8 * Math.SQRT1_2);
  expect(sky.uniforms.skyTime.value.y).toBeCloseTo(750 / (12 * DAY_MS), 8);
  sky.update(start + 1500);
  expect(sky.clock.target).toBeNull();
  expect(sky.clock.minutes).toBeCloseTo(720);
  expect(sky.sun.y).toBeCloseTo(0.8);
  sky.update(start + 1500 + DAY_MS / 24);
  expect(sky.clock.minutes).toBeCloseTo(780);
});

it("crosses midnight by the short route and retargets from the current sky", () => {
  const sky = new Daylight();
  const start = (17 / 24) * DAY_MS;
  sky.update(start);
  expect(sky.clock.minutes).toBeCloseTo(23 * 60);
  sky.clock.seek(60);
  sky.update(start + 750);
  expect(sky.sun.y).toBeCloseTo(-0.8);
  const atMidnight = sky.sun.clone();
  sky.clock.seek(22 * 60);
  sky.update(start + 750);
  expect(sky.sun.distanceTo(atMidnight)).toBeCloseTo(0);
  sky.update(start + 1500);
  expect(sky.clock.minutes).toBeCloseTo(23 * 60);
  sky.update(start + 2250);
  expect(sky.clock.minutes).toBeCloseTo(22 * 60);
});

it("matches a late joiner's solar and lunar position during and after a change", () => {
  const host = new Daylight();
  const start = DAY_MS * 1234 + 42;
  host.update(start);
  const record = host.clock.seek(17 * 60 + 5);
  for (const delay of [370, 1500, 30_000, 2 * DAY_MS]) {
    const peer = new Daylight();
    peer.clock.receive(record);
    peer.clock.receive({ start, from: 0, to: Infinity });
    host.update(start + delay);
    peer.update(start + delay);
    expect(peer.sun).toEqual(host.sun);
    expect(peer.moon).toEqual(host.moon);
    expect(peer.uniforms.skyTime.value).toEqual(host.uniforms.skyTime.value);
  }
});
