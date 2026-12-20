import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { audioManager } from "./AudioManager";
import { RangeSounds } from "./RangeSounds";
import { RoomAcoustics } from "./RoomAcoustics";
import clips from "./range.json";

const position: [number, number, number] = [1, 1.5, -2];
const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
const param = (value = 0) => ({ value, setTargetAtTime: vi.fn() });
const source = () => ({
  ...node(),
  playbackRate: { value: 1 },
  start: vi.fn<(when: number, offset: number) => void>(),
  stop: vi.fn(),
  onended: null as (() => void) | null,
});

function fixture(sampleRate = 48000) {
  const ctx = {
    currentTime: 12,
    sampleRate,
    createBufferSource: vi.fn(source),
    createPanner: vi.fn(() => ({
      ...node(),
      positionX: param(),
      positionY: param(),
      positionZ: param(),
    })),
    createGain: vi.fn(() => ({ ...node(), gain: param(1) })),
    createDelay: vi.fn(() => ({ ...node(), delayTime: param() })),
    createBiquadFilter: vi.fn(() => ({
      ...node(),
      Q: param(),
      frequency: param(),
    })),
    createMediaStreamSource: vi.fn(node),
    listener: { setPosition: vi.fn(), setOrientation: vi.fn() },
    createConvolver: vi.fn(() => ({
      ...node(),
      buffer: null as AudioBuffer | null,
      normalize: true,
    })),
    createWaveShaper: vi.fn(() => ({
      ...node(),
      curve: null as Float32Array | null,
    })),
    createAnalyser: () => ({ ...node(), frequencyBinCount: 128 }),
    createBuffer: (channels: number, length: number) => {
      const data = Array.from(
        { length: channels },
        () => new Float32Array(length),
      );
      return { length, getChannelData: (i: number) => data[i] };
    },
    decodeAudioData: vi.fn(async () => ({})),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new ArrayBuffer(10))),
  );
  const context = ctx as unknown as AudioContext;
  const output = node() as unknown as AudioNode;
  const room = new RoomAcoustics(context, output);
  const bank = new RangeSounds(context, room);
  return { bank, ctx, room, sources: ctx.createBufferSource.mock.results };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([44100, 48000])(
  "preserves a stereo tail for each room at %i Hz",
  (rate) => {
    const { ctx } = fixture(rate);
    const lengths = [];
    for (const { value: convolver } of ctx.createConvolver.mock.results) {
      expect(convolver.normalize).toBe(false);
      const response: AudioBuffer = convolver.buffer!;
      lengths.push(response.length / rate);
      if (response.length / rate !== 3.25) continue;
      const left = response.getChannelData(0);
      const right = response.getChannelData(1);
      // No echo over the initial crack, then a reflection from the far wall.
      expect(left.subarray(0, rate * 0.008).some(Boolean)).toBe(false);
      expect(left[Math.round((120 * rate) / 343)]).toBeGreaterThan(0.02);
      const energy = (at: number) =>
        left
          .subarray(rate * at, rate * (at + 0.25))
          .reduce((sum, x) => sum + x * x, 0);
      expect(energy(1)).toBeGreaterThan(0.0001);
      expect(energy(2)).toBeLessThan(energy(1) / 10);
      expect(left[rate]).not.toBe(right[rate]);
    }
    expect(lengths).toEqual([1.45, 2.55, 3.25, 3.8]);
    expect(ctx.createConvolver).toHaveBeenCalledTimes(4);
  },
);

it("preserves single-shot attacks and rounds off overlapping peaks", () => {
  const { ctx } = fixture();
  const limiter = ctx.createWaveShaper.mock.results[0].value;
  const input = ctx.createGain.mock.results
    .map((result) => result.value)
    .find((gain) => gain.connect.mock.lastCall?.[0] === limiter)!;
  const curve = limiter.curve!;
  const output = (level: number) =>
    curve[
      Math.round(((1 + level * input.gain.value) * (curve.length - 1)) / 2)
    ];
  expect(output(0.5)).toBeCloseTo(0.5);
  expect(output(1)).toBeGreaterThan(0.8);
  expect(output(4)).toBeLessThan(1);
  expect(output(-4)).toBeCloseTo(-output(4));
});

it("models propagation, the floor reflection, walls and motion for every emitter", () => {
  const { room, ctx } = fixture();
  const blocked = vi.fn(() => false);
  room.world = { zoneAt: ([x]) => (x > 15 ? "range" : "court"), blocked };
  room.listen([0, 2, 0]);
  const voice = room.source([10, 2, 0]);
  const direct = ctx.createDelay.mock.results[0].value;
  const floor = ctx.createDelay.mock.results[1].value;
  expect(direct.delayTime.value).toBeCloseTo(10 / 343, 5);
  expect(floor.delayTime.value).toBeCloseTo(Math.hypot(10, 4) / 343, 5);
  const send = direct.connect.mock.calls[1][0];
  const court = send.connect.mock.lastCall[0];
  expect(court.buffer.length / ctx.sampleRate).toEqual(2.55);
  blocked.mockReturnValue(true);
  ctx.currentTime += 0.2;
  voice.move([20, 2, 0]);
  room.listen([0, 2, 0]);
  expect(voice.input.frequency.setTargetAtTime).toHaveBeenCalledWith(
    900,
    ctx.currentTime,
    expect.any(Number),
  );
  expect(send.disconnect).toHaveBeenCalledOnce();
  expect(send.connect.mock.lastCall[0].buffer.length / ctx.sampleRate).toEqual(
    3.25,
  );
  expect(court.disconnect).not.toHaveBeenCalled();
  voice.release();
  ctx.currentTime += 1;
  room.listen([0, 2, 0]);
  expect(blocked).toHaveBeenCalledTimes(2);
});

it("decodes once, rotates takes, and stops pitched sounds at the end of their cue", async () => {
  const { bank, ctx, sources } = fixture();
  expect(bank.play("rifle", position)).toBe(false);
  await bank.load();
  vi.spyOn(Math, "random").mockReturnValue(0);
  bank.play("rifle", position);
  bank.play("rifle", position);
  bank.play("ceramic", position, 1.35);
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(1);
  expect(sources[0].value.start).toHaveBeenCalledWith(12, clips.rifle[0][0]);
  expect(sources[1].value.start).toHaveBeenCalledWith(12, clips.rifle[1][0]);
  expect(sources[2].value.playbackRate.value).toBe(1.35);
  expect(sources[2].value.stop).toHaveBeenCalledWith(
    12 + clips.ceramic[0][1] / 1.35,
  );
  const panner = ctx.createPanner.mock.results[2].value;
  expect(panner.connect.mock.lastCall![0]).toBe(
    ctx.createPanner.mock.results[0].value.connect.mock.lastCall![0],
  );
  expect([
    panner.positionX.value,
    panner.positionY.value,
    panner.positionZ.value,
  ]).toEqual(position);
  sources[2].value.onended!();
  expect(
    ctx.createBiquadFilter.mock.results[2].value.disconnect,
  ).toHaveBeenCalledOnce();
});

it("keeps the actual takes consistent and leaves at least 4 dB of peak headroom", async () => {
  const { bank, sources } = fixture();
  await bank.load();
  const random = vi.spyOn(Math, "random");
  const wav = readFileSync(new URL("./range.wav", import.meta.url));
  const rate = wav.readUInt32LE(24);
  const data = wav.indexOf("data") + 8;
  const window = Math.round(0.08 * rate);
  const levels = new Map<string, number>();
  for (const clip of Object.keys(clips) as (keyof typeof clips)[]) {
    const takes = clips[clip].map(([offset, duration], index, variants) => {
      random.mockReturnValue(index / variants.length);
      bank.play(clip, position);
      const source = sources.at(-1)!.value;
      expect(source.start.mock.calls[0][1]).toBe(offset);
      const gain = source.connect.mock.calls[0][0].gain.value;
      source.onended!();

      // Independently check the packed mono PCM with unweighted rolling RMS.
      const start = data + 2 * Math.round(offset * rate);
      const sample = (i: number) =>
        (wav.readInt16LE(start + 2 * i) / 32768) * gain;
      let peak = 0,
        energy = 0,
        loudest = 0;
      for (let i = 0; i < Math.round(duration * rate); i++) {
        const x = sample(i);
        peak = Math.max(peak, Math.abs(x));
        energy += x * x;
        if (i >= window) energy -= sample(i - window) ** 2;
        loudest = Math.max(loudest, energy);
      }
      expect(20 * Math.log10(peak), clip).toBeLessThan(-4);
      return 10 * Math.log10(loudest / window);
    });
    expect(Math.max(...takes) - Math.min(...takes), clip).toBeLessThan(1);
    levels.set(clip, Math.max(...takes));
  }
  for (const landing of ["padded", "timber"]) {
    expect(levels.get(landing)!).toBeGreaterThan(-27);
    for (const shot of ["rifle", "pistol", "smg"]) {
      const gap = levels.get(shot)! - levels.get(landing)!;
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThan(5);
    }
  }
  expect(levels.get("brass")!).toBeLessThan(levels.get("bolt")! - 5);
});

it("preserves the impact strength when normalizing pitched landing sounds", async () => {
  const { bank, sources } = fixture();
  await bank.load();
  vi.spyOn(Math, "random").mockReturnValue(0);
  for (const strength of [1, 0.6, 0.3])
    bank.play("padded", position, 0.8, strength);
  // The first and third calls use the same take.
  const gains = sources.map(
    ({ value }) => value.connect.mock.calls[0][0].gain.value,
  );
  expect(gains[2]).toBeCloseTo(gains[0] * 0.3, 5);
});

it("limits overlapping tails separately from gunfire and frees ended voices", async () => {
  const { bank, sources } = fixture();
  await bank.load();
  for (let i = 0; i < 100; i++) bank.play("steel", position);
  const count = sources.length;
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(100);
  expect(bank.play("pistol", position)).toBe(true);
  expect(sources).toHaveLength(count + 1);
  sources[0].value.onended!();
  bank.play("steel", position);
  expect(sources).toHaveLength(count + 2);
});

it("leaves synthesis available if the sample bank fails to decode", async () => {
  const { bank, ctx, sources } = fixture();
  ctx.decodeAudioData.mockRejectedValueOnce(new Error("corrupt audio"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await bank.load();
  expect(bank.play("pistol", position)).toBe(false);
  expect(sources).toHaveLength(0);
});

it("keeps a busy collapse from taking voices reserved for shots and bullet hits", async () => {
  const { bank, sources } = fixture();
  await bank.load();
  for (let i = 0; i < 80; i++) bank.play("timber", position, 0.85, 0.6);
  expect(sources).toHaveLength(8);
  bank.play("rifle", position);
  bank.play("glass", position);
  expect(sources).toHaveLength(10);
  sources[0].value.onended!();
  bank.play("clatter", position);
  expect(sources).toHaveLength(11);
});

it("spatializes speech and world sounds through the same room while preserving peer mute", async () => {
  const { ctx, sources } = fixture();
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor() {
        return ctx;
      }
    },
  );
  await audioManager.init();
  await vi.waitFor(() => expect(ctx.decodeAudioData).toHaveBeenCalledOnce());
  vi.stubGlobal(
    "Audio",
    class {
      play() {
        return Promise.resolve();
      }
    },
  );
  audioManager.updateListener([0, 1.5, 0], [0, 0, -1], [0, 1, 0]);
  audioManager.addRemoteStream(7, {} as MediaStream);
  audioManager.updateRemotePlayer(7, position);
  audioManager.playWeaponSound(position, "rifle");
  expect(sources).toHaveLength(1);
  audioManager.playCasing([2, 0.01, 0], 5, 1.3);
  audioManager.playWeaponSound([20, 1, 1], "smg");
  audioManager.playReload(position, true);
  audioManager.playReload(position, false);
  audioManager.playImpact(position, "plywood");
  audioManager.playTargetHit(position, true);
  audioManager.playCeramicSound(position);
  audioManager.playWoodBreak(position);
  audioManager.playBump(position, "clatter", 0.6, 0.9);
  audioManager.playImpact(position, "soft");
  audioManager.playBounceSound(position, "floor", 4.4);
  audioManager.playBounceSound(position, "floor", 12);
  audioManager.playBounceSound(position, "backboard", 7);
  audioManager.playBounceSound(position, "rim", 5);
  const order = sources.map(({ value }) => {
    const [, offset] = value.start.mock.calls[0];
    return Object.keys(clips).find((k) =>
      clips[k as keyof typeof clips].some(([start]) => start === offset),
    );
  });
  expect(order).toEqual([
    "rifle",
    "brass",
    "smg",
    "slide",
    "bolt",
    "plywood",
    "ceramic",
    "shatter",
    "splinter",
    "clatter",
    "soft",
    "floor",
    "floor",
    "backboard",
    "rim",
  ]);
  const [dribble, bounce] = sources
    .slice(11, 13)
    .map(({ value }) => value.connect.mock.calls[0][0].gain.value);
  expect(dribble).toBeGreaterThan(0);
  expect(dribble).toBeLessThan(bounce);
  expect(bounce).toBeCloseTo(1);
  expect(sources[1].value.playbackRate.value).toBe(1.3);
  expect(sources[6].value.playbackRate.value).toBeGreaterThan(1);
  const direct = ctx.createDelay.mock.results;
  expect(direct[0].value.delayTime.value).toBe(direct[2].value.delayTime.value);
  const voiceSend = direct[0].value.connect.mock.calls[1][0];
  const shotSend = direct[2].value.connect.mock.calls[1][0];
  expect(voiceSend.gain.value).toBe(shotSend.gain.value);
  expect(voiceSend.connect.mock.lastCall[0]).toBe(
    shotSend.connect.mock.lastCall[0],
  );
  const peerGain =
    ctx.createMediaStreamSource.mock.results[0].value.connect.mock.lastCall![0];
  audioManager.setPeerMuted(7, true);
  expect(peerGain.gain.value).toBe(0);
  audioManager.removeRemoteStream(7);
  expect(peerGain.disconnect).toHaveBeenCalledOnce();
});
