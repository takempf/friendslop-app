import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, expect, it, vi } from "vitest";
import { RangeSounds } from "@/engine/audio/RangeSounds";
import { RoomAcoustics } from "@/engine/audio/RoomAcoustics";
import { WEAPONS } from "@/gameplay/equipment/weapons";

const native = createRequire(
  new URL("../../node_modules/.voice/index.js", import.meta.url),
);
const { OfflineAudioContext } = native("node-web-audio-api");
const bank = readFileSync(
  new URL("../../src/assets/audio/range.wav", import.meta.url),
);
const rate = 48000;

beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response(bank));
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  return () => {
    random.mockRestore();
    vi.unstubAllGlobals();
  };
});

// Render each sound separately through the same spatial mix.
async function render(zone, clip, distance, effect, highpass = 0) {
  const ctx = new OfflineAudioContext(2, rate, rate);
  let output = ctx.destination;
  if (highpass) {
    output = ctx.createBiquadFilter();
    output.type = "highpass";
    output.frequency.value = highpass;
    output.connect(ctx.destination);
  }
  const room = new RoomAcoustics(ctx, output);
  room.world = { zoneAt: () => zone, blocked: () => false };
  ctx.listener.positionY.value = 1.6;
  room.listen([0, 1.6, 0]);
  const sounds = new RangeSounds(ctx, room);
  await sounds.load();
  expect(sounds.play(clip, [0, 1.6, -distance], { effect })).toBe(true);
  return ctx.startRendering();
}

function energy(buffer, start, seconds = 0.08) {
  const offset = Math.round(start * rate);
  const end = offset + Math.round(seconds * rate);
  let sum = 0;
  for (let ear = 0; ear < 2; ear++) {
    const samples = buffer.getChannelData(ear);
    for (let i = offset; i < end; i++) sum += samples[i] ** 2;
  }
  return sum;
}

it("gives the B-36 a sharp initial crack above the low muzzle blast", async () => {
  const muzzle = 1.1;
  const arrival = muzzle / 343;
  const crack = await render("range", "heavy", muzzle, "gunshot", 2000);
  const rifle = await render("range", "rifle", muzzle, "gunshot", 2000);
  const full = await render("range", "heavy", muzzle, "gunshot");
  const attack = energy(crack, arrival, 0.012);
  // The first 12 ms should cut through more strongly than a Dragon shot.
  expect(attack).toBeGreaterThan(2 * energy(rifle, arrival, 0.012));
  const punch = energy(full, arrival + 0.022, 0.035);
  expect(punch).toBeGreaterThan(0.25 * attack);
  expect(punch).toBeGreaterThan(4 * energy(crack, arrival + 0.022, 0.035));
});

it.each([
  ["range", "ceramic", 8],
  ["range", "ceramic", 50],
  ["lab", "steel", 12],
  ["lab", "plywood", 12],
])(
  "keeps the %s %s impact at %i m audible over the rifle echo",
  async (zone, clip, distance) => {
    const muzzle = 0.8;
    const shot = await render(zone, "rifle", muzzle, "gunshot");
    const strike = await render(zone, clip, distance, "hit");
    const flight = (distance - muzzle) / WEAPONS.dragon.speed;
    const travel = distance / 343;
    const echo = energy(shot, flight + travel);
    expect(echo).toBeGreaterThan(0);
    const margin = 10 * Math.log10(energy(strike, travel) / echo);
    console.log(
      `${clip} at ${distance} m · ${margin.toFixed(1)} dB above echo`,
    );
    expect(margin).toBeGreaterThan(2);
  },
);

it.each([
  ["lab", 20],
  ["range", 50],
])(
  "keeps a distinct crack and a boom louder than the rifle in the %s at %i m",
  async (zone, distance) => {
    const shot = await render(zone, "rifle", 0.8, "gunshot");
    const blast = await render(zone, "explosion", distance, "explosion");
    const arrival = distance / 343;
    const crack = energy(blast, arrival, 0.02);
    const gap = energy(blast, arrival + 0.042, 0.02);
    const boom = energy(blast, arrival + 0.08);
    // At least 6 dB of separation and 6 dB over the muzzle's first 80 ms.
    expect(crack).toBeGreaterThan(4 * gap);
    expect(boom).toBeGreaterThan(4 * energy(shot, 0.8 / 343));
  },
);
