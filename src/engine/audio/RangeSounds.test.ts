import { readFileSync } from "node:fs";
import { RANGE } from "@/constants/range";
import { beginStartup, endStartup } from "@/engine/startup";
import { afterEach, expect, it, vi } from "vitest";
import { audioManager } from "./AudioManager";
import { RangeSounds } from "./RangeSounds";
import { RoomAcoustics } from "./RoomAcoustics";
import clips from "@/assets/audio/range.json";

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

function microphone() {
  const track = {
    enabled: true,
    stop: vi.fn(),
    addEventListener: vi.fn(),
    readyState: "live",
    getSettings: () => ({ deviceId: "hidden", echoCancellation: true }),
  };
  return { getTracks: () => [track], getAudioTracks: () => [track] };
}

function fixture(sampleRate = 48000) {
  const ctx = {
    currentTime: 12,
    sampleRate,
    createBufferSource: vi.fn(source),
    createPanner: vi.fn(() => ({
      ...node(),
      rolloffFactor: 1,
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
    createMediaStreamSource: vi.fn((mediaStream: MediaStream) => ({
      ...node(),
      mediaStream,
    })),
    createMediaStreamDestination: vi.fn(() => ({
      ...node(),
      channelCount: 2,
      stream: microphone(),
    })),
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
    createAnalyser: () => ({
      ...node(),
      frequencyBinCount: 128,
      getByteTimeDomainData: (data: Uint8Array) => data.fill(128),
    }),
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
      const roundTrip = 2 * (RANGE.firingLine - RANGE.back);
      expect(left[Math.round((roundTrip * rate) / 343)]).toBeGreaterThan(0.02);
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
  bank.play("ceramic", position, { rate: 1.35 });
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
  const wav = readFileSync(
    new URL("../../assets/audio/range.wav", import.meta.url),
  );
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
  expect(levels.get("explosion")!).toBeGreaterThan(levels.get("rifle")! + 8);
  expect(levels.get("basket")!).toBeGreaterThan(levels.get("throw")!);
});

it("preserves the impact strength when normalizing pitched landing sounds", async () => {
  const { bank, sources } = fixture();
  await bank.load();
  vi.spyOn(Math, "random").mockReturnValue(0);
  for (const strength of [1, 0.6, 0.3])
    bank.play("padded", position, { rate: 0.8, intensity: strength });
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
  bank.play("ceramic", position, { effect: "hit" });
  expect(sources).toHaveLength(count + 3);
});

it("reports streaming audio without changing the samples or fetching twice", async () => {
  const { bank, ctx } = fixture();
  const join = beginStartup({});
  const stream = new TransformStream<Uint8Array>();
  const writer = stream.writable.getWriter();
  vi.mocked(fetch).mockResolvedValueOnce(new Response(stream.readable));
  try {
    const loading = bank.load();
    await writer.write(Uint8Array.of(1, 2));
    expect(join.snapshot()).toMatchObject({
      sound: "loading",
      bank: { loaded: 2 },
    });
    await writer.write(Uint8Array.of(3));
    await writer.close();
    await loading;
    expect(fetch).toHaveBeenCalledOnce();
    expect(ctx.decodeAudioData).toHaveBeenCalledWith(
      Uint8Array.of(1, 2, 3).buffer,
    );
    expect(join.snapshot()).toMatchObject({
      sound: "ready",
      bank: { loaded: 3 },
    });
  } finally {
    endStartup();
  }
});

it("leaves synthesis available if the sample bank fails to decode", async () => {
  const { bank, ctx, sources } = fixture();
  ctx.decodeAudioData.mockRejectedValueOnce(new Error("corrupt audio"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await bank.load();
  expect(bank.play("pistol", position)).toBe(false);
  expect(bank.play("explosion", position)).toBe(false);
  expect(sources).toHaveLength(0);
});

it("keeps a busy collapse from taking voices reserved for shots and bullet hits", async () => {
  const { bank, sources } = fixture();
  await bank.load();
  for (let i = 0; i < 80; i++)
    bank.play("timber", position, { rate: 0.85, intensity: 0.6 });
  expect(sources).toHaveLength(8);
  bank.play("rifle", position);
  bank.play("glass", position);
  expect(sources).toHaveLength(10);
  sources[0].value.onended!();
  bank.play("clatter", position);
  expect(sources).toHaveLength(11);
});

async function loadManager(manager: typeof audioManager) {
  const { ctx, sources } = fixture();
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor() {
        return ctx;
      }
    },
  );
  await manager.init();
  await vi.waitFor(() => expect(ctx.decodeAudioData).toHaveBeenCalledOnce());
  return { ctx, sources };
}

it.each(["range", "lab"] as const)(
  "prioritizes clear local hits in the %s without boosting other rooms",
  async (zone) => {
    vi.resetModules();
    const { audioManager: manager } = await import("./AudioManager");
    const { ctx } = await loadManager(manager);
    let blocked = false;
    manager.bindWorld({
      zoneAt: ([x]) => (x < 0 ? "court" : zone),
      blocked: () => blocked,
    });
    const at: [number, number, number] = [0, 1.5, -20];
    const rolloff = () =>
      ctx.createPanner.mock.results.at(-1)!.value.rolloffFactor;
    manager.playTargetHit(at, true, true);
    const local = rolloff();
    expect(local).toBeGreaterThan(0);
    manager.playImpact(at, "steel", true);
    expect(rolloff()).toBe(local);
    manager.playTargetHit(at, false, false);
    const remote = rolloff();
    expect(remote).toBeGreaterThan(local);
    expect(remote).toBeLessThan(1);
    manager.playBump(at, "drum", 0.7, 0.9);
    expect(rolloff()).toBe(remote);
    manager.playWoodBreak(at);
    expect(rolloff()).toBeLessThan(remote);
    manager.playCasing(at, 4, 1);
    expect(rolloff()).toBe(1);
    manager.playHandling(at, "pickup");
    expect(rolloff()).toBe(1);
    manager.playImpact([-5, 1, -15], "glass", true);
    expect(rolloff()).toBe(1);
    blocked = true;
    manager.playImpact(at, "plywood", true);
    expect(rolloff()).toBe(1);
    expect(
      ctx.createBiquadFilter.mock.results.at(-1)!.value.frequency.value,
    ).toBe(900);
  },
);

it("gives the Kestrel a lower report and delayed cylinder click", async () => {
  vi.resetModules();
  const { audioManager: manager } = await import("./AudioManager");
  const { sources } = await loadManager(manager);
  vi.spyOn(Math, "random").mockReturnValue(0);
  manager.playWeaponSound(position, "revolver");
  expect(sources).toHaveLength(2);
  expect(sources[0].value.start).toHaveBeenCalledWith(12, clips.pistol[0][0]);
  expect(sources[0].value.playbackRate.value).toBe(0.81);
  expect(sources[1].value.start).toHaveBeenCalledWith(12.125, clips.tink[0][0]);
});

it("plays a different full-speed B-36 take on each successive shot", async () => {
  vi.resetModules();
  const { audioManager: manager } = await import("./AudioManager");
  const { ctx, sources } = await loadManager(manager);
  vi.spyOn(Math, "random").mockReturnValue(0);
  manager.playWeaponSound(position, "heavy");
  ctx.currentTime += 1;
  manager.playWeaponSound(position, "heavy");
  expect(sources).toHaveLength(2);
  for (const [i, { value }] of sources.entries()) {
    expect(value.start).toHaveBeenCalledWith(12 + i, clips.heavy[i][0]);
    expect(value.playbackRate.value).toBe(1);
  }
  expect(ctx.createPanner).toHaveBeenCalledTimes(2);
});

it("stages a chain reaction, cycles the Raven slide and keeps menu ticks out of the room", async () => {
  vi.resetModules();
  const { audioManager: manager } = await import("./AudioManager");
  const { ctx, sources } = await loadManager(manager);
  vi.spyOn(Math, "random").mockReturnValue(0);
  manager.playWeaponSound(position, "explosion");
  manager.playWeaponSound([1, 1, -3], "explosion");
  manager.playWeaponSound([1, 1, -4], "explosion");
  for (const { value } of ctx.createPanner.mock.results) {
    // Retain at least half the direct amplitude at the 50 m target.
    expect(value.rolloffFactor).toBeGreaterThan(0);
    expect(value.rolloffFactor).toBeLessThanOrEqual(2 / (50 - 2));
  }
  const [first, second, third] = sources.map(({ value }) => value);
  expect(first.start).toHaveBeenCalledWith(12, clips.explosion[0][0]);
  expect(first.stop).toHaveBeenCalledWith(12 + 2.22);
  expect(second.start).toHaveBeenCalledWith(12 + 0.069, clips.explosion[1][0]);
  expect(third.start.mock.calls[0][0]).toBeCloseTo(12.138, 5);
  expect(second.stop.mock.calls[0][0]).toBeCloseTo(12.069 + 2.22 / 0.95);
  expect(second.connect.mock.calls[0][0].gain.value).toBeLessThan(
    first.connect.mock.calls[0][0].gain.value,
  );
  ctx.currentTime = 13;
  manager.playWeaponSound(position, "pistol");
  expect(sources[3].value.start).toHaveBeenCalledWith(13, clips.pistol[0][0]);
  expect(sources[4].value.start).toHaveBeenCalledWith(
    13.034,
    clips.slide[0][0],
  );
  manager.playHandling(position, "throw", 0.5);
  manager.playBasket(position);
  manager.playMenu();
  expect(sources[5].value.start).toHaveBeenCalledWith(13, clips.throw[0][0]);
  expect(sources[6].value.start).toHaveBeenCalledWith(13, clips.basket[0][0]);
  expect(sources[7].value.start).toHaveBeenCalledWith(13, clips.menu[0][0]);
  expect(ctx.createPanner).toHaveBeenCalledTimes(7);
  expect(ctx.createDelay).toHaveBeenCalledTimes(14);
});

it("spatializes speech without effect delays or a full-strength room return and preserves peer mute", async () => {
  const { ctx, sources } = await loadManager(audioManager);
  vi.stubGlobal(
    "Audio",
    class {
      play() {
        return Promise.resolve();
      }
    },
  );
  audioManager.updateListener([0, 1.5, 0], [0, 0, -1], [0, 1, 0]);
  const remote = microphone() as unknown as MediaStream;
  audioManager.addRemoteStream(7, remote);
  audioManager.addRemoteStream(7, remote);
  expect(ctx.createMediaStreamSource).toHaveBeenCalledOnce();
  audioManager.updateRemotePlayer(7, position);
  expect(audioManager.getVoiceState().playback).toMatchObject([
    {
      id: 7,
      track: "live",
      level: 0,
      spatial: { room: "atrium", blocked: false, distance: Math.sqrt(5) },
    },
  ]);
  expect(ctx.createDelay).not.toHaveBeenCalled();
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
  const panner = ctx.createPanner.mock.results[0].value;
  expect(panner.positionZ.value).toBe(position[2]);
  const voiceSend = panner.connect.mock.calls[1][0];
  const shotSend =
    ctx.createDelay.mock.results[0].value.connect.mock.calls[1][0];
  expect(voiceSend.gain.value).toBeLessThan(shotSend.gain.value / 4);
  expect(voiceSend.connect.mock.lastCall[0]).toBe(
    shotSend.connect.mock.lastCall[0],
  );
  const peerGain =
    ctx.createMediaStreamSource.mock.results[0].value.connect.mock.lastCall![0];
  audioManager.setPeerMuted(7, true);
  expect(peerGain.gain.value).toBe(0);
  audioManager.addRemoteStream(7, {} as MediaStream);
  const [oldSource, replacement] = ctx.createMediaStreamSource.mock.results;
  expect(oldSource.value.disconnect).toHaveBeenCalledOnce();
  expect(replacement.value.connect).toHaveBeenCalledWith(peerGain);
  expect(peerGain.gain.value).toBe(0);
  audioManager.removeRemoteStream(7);
  expect(replacement.value.disconnect).toHaveBeenCalledOnce();
  expect(peerGain.disconnect).toHaveBeenCalledOnce();
});

it("keeps one mono path across device changes and releases the mic when switched off", async () => {
  const { ctx } = fixture();
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor() {
        return ctx;
      }
    },
  );
  const first = microphone(),
    second = microphone();
  const getUserMedia = vi
    .fn()
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce(second);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.resetModules();
  const { audioManager: audio } = await import("./AudioManager");
  await audio.init();
  await audio.setMicMuted(true);
  const gains = ctx.createGain.mock.calls.length;
  expect(audio.outgoingStream()).toBeUndefined();
  expect(getUserMedia).not.toHaveBeenCalled();
  await audio.setMicMuted(false);
  const outgoing = audio.outgoingStream()!;
  const state = audio.getVoiceState();
  expect(state.mic).toMatchObject({ enabled: true, echoCancellation: true });
  expect(JSON.stringify(state)).not.toContain("hidden");
  const settings = {
    channelCount: 1,
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression: true,
  };
  expect(getUserMedia).toHaveBeenNthCalledWith(1, { audio: settings });
  await expect(audio.setInputDevice("missing")).rejects.toThrow("unavailable");
  expect(first.getTracks()[0].stop).not.toHaveBeenCalled();
  await audio.setInputDevice("headset");
  expect(getUserMedia).toHaveBeenLastCalledWith({
    audio: { ...settings, deviceId: { exact: "headset" } },
  });
  expect(first.getTracks()[0].stop).toHaveBeenCalledOnce();
  expect(audio.outgoingStream()).toBe(outgoing);
  expect(ctx.createGain).toHaveBeenCalledTimes(gains);
  expect(ctx.createMediaStreamDestination).toHaveBeenCalledOnce();
  const destination = ctx.createMediaStreamDestination.mock.results[0].value;
  expect(destination.channelCount).toBe(1);
  expect(outgoing).toBe(destination.stream);
  for (const { value } of ctx.createMediaStreamSource.mock.results)
    expect(value.connect).toHaveBeenCalledWith(destination);
  audio.addRemoteStream(8, outgoing);
  expect(audio.getPeerCount()).toBe(0);
  await audio.setMicMuted(true);
  expect(audio.outgoingStream()).toBeUndefined();
  expect(second.getTracks()[0].stop).toHaveBeenCalledOnce();
  expect(outgoing.getTracks()[0].stop).not.toHaveBeenCalled();
  const third = microphone();
  getUserMedia.mockResolvedValueOnce(third);
  await audio.setMicMuted(false);
  expect(audio.outgoingStream()).toBe(outgoing);
  const pending = microphone();
  getUserMedia.mockResolvedValueOnce(pending);
  const deviceChange = audio.setInputDevice("usb");
  audio.stopLocalStream();
  await expect(deviceChange).rejects.toMatchObject({ name: "AbortError" });
  for (const stream of [second, third, pending, outgoing])
    expect(stream.getTracks()[0].stop).toHaveBeenCalledOnce();
});

it("opens the microphone on a device chosen before joining and falls back if it is gone", async () => {
  const { ctx } = fixture();
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor() {
        return ctx;
      }
    },
  );
  const getUserMedia = vi.fn(async () => microphone());
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.resetModules();
  const { audioManager: audio } = await import("./AudioManager");
  await audio.init();
  await audio.setInputDevice("headset");
  expect(getUserMedia).not.toHaveBeenCalled();
  const settings = {
    channelCount: 1,
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression: true,
  };
  await audio.setMicMuted(false);
  expect(getUserMedia).toHaveBeenLastCalledWith({
    audio: { ...settings, deviceId: { ideal: "headset" } },
  });
  // Rejoining a room reopens the same device, and default needs no constraint.
  audio.stopLocalStream();
  await audio.setMicMuted(false);
  expect(getUserMedia).toHaveBeenLastCalledWith({
    audio: { ...settings, deviceId: { ideal: "headset" } },
  });
  await audio.setInputDevice("default");
  expect(getUserMedia).toHaveBeenLastCalledWith({ audio: settings });
  audio.stopLocalStream();
  await audio.setMicMuted(false);
  expect(getUserMedia).toHaveBeenLastCalledWith({ audio: settings });
});
