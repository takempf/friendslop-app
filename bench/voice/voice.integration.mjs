import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { VoiceStats } from "@/engine/networking/voiceStats";
import { WebrtcConn } from "y-webrtc";
import { YjsWebRtcAdapter } from "@/engine/networking/YjsWebRtcAdapter";
import { RoomAcoustics } from "@/engine/audio/RoomAcoustics";

const native = createRequire(
  new URL("../../node_modules/.voice/index.js", import.meta.url),
);
const wrtc = native("@roamhq/wrtc");
const { RTCAudioSource, RTCAudioSink } = wrtc.nonstandard;
const { OfflineAudioContext } = native("node-web-audio-api");
const rate = 48000;

// Use separate Yjs rooms to prevent same-process BroadcastChannel shortcuts.
// Only signaling is local. WebrtcConn, simple-peer, audio and data channels are real.
vi.mock("y-webrtc", async (original) => {
  const lib = await original();
  return {
    ...lib,
    WebrtcProvider: class extends lib.WebrtcProvider {
      constructor(name, doc, options) {
        super(name, doc, { ...options, signaling: [] });
      }
    },
  };
});

function link(a, b, initiator) {
  const room = a.provider.room;
  const other = b.provider.room;
  room.provider.peerOpts = {
    ...room.provider.peerOpts,
    wrtc,
    config: { iceServers: [] },
  };
  const signal = {
    send({ data }) {
      other.webrtcConns.get(room.peerId)?.peer.signal(data.signal);
    },
  };
  const conn = new WebrtcConn(signal, initiator, other.peerId, room);
  room.webrtcConns.set(other.peerId, conn);
  room.provider.emit("peers", [{ added: [other.peerId], removed: [] }]);
}

function tone(hz) {
  const source = new RTCAudioSource();
  const stream = new wrtc.MediaStream([source.createTrack()]);
  // Integral cycles per 10 ms block.
  const samples = Int16Array.from({ length: rate / 100 }, (_, i) =>
    Math.round(8000 * Math.sin((2 * Math.PI * hz * i) / rate)),
  );
  return { stream, play: () => source.onData({ samples, sampleRate: rate }) };
}

it.each([null, 0, 1])(
  "delivers two-way voice during movement (late mic index %s)",
  async (late) => {
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { location: { host: "localhost" } }),
    );
    const peers = [new YjsWebRtcAdapter(), new YjsWebRtcAdapter()];
    const mics = [tone(400), tone(700)];
    const received = [[], []];
    const streams = [[], []];
    const sinks = [];
    const moves = [0, 0];
    let tick = 0;
    let timer;
    try {
      for (const [i, sync] of peers.entries()) {
        await sync.connect("voice-" + i);
        if (late !== i) sync.setLocalStream(mics[i].stream);
        sync.onPlayerMove = () => moves[i]++;
        sync.onPlayerStream = (id, stream) => {
          streams[i].push({ id, stream });
          if (sinks[i]) return;
          const sink = new RTCAudioSink(stream.getAudioTracks()[0]);
          sinks[i] = sink;
          sink.ondata = ({ samples, sampleRate, channelCount }) => {
            // Estimate frequency using positive crossings on the first channel.
            let crossings = 0;
            const rms = Math.sqrt(
              samples.reduce((sum, v) => sum + v * v, 0) / samples.length,
            );
            for (let j = channelCount; j < samples.length; j += channelCount)
              if (samples[j - channelCount] <= 0 && samples[j] > 0) crossings++;
            received[i].push(
              rms < 100
                ? 0
                : (crossings * sampleRate * channelCount) / samples.length,
            );
          };
        };
      }
      link(peers[0], peers[1], true);
      link(peers[1], peers[0], false);
      timer = setInterval(() => {
        for (const mic of mics) mic.play();
        if (++tick % 5 === 0)
          for (const sync of peers)
            sync.updateMyPresence({
              position: [tick / 100, 1, 0],
              rotation: [0, 0, 0],
            });
      }, 10);
      await vi.waitFor(() => expect(moves.every((n) => n > 3)).toBe(true), {
        timeout: 6000,
      });
      if (late !== null) {
        // The other player should hear silence until this microphone joins.
        expect(streams[1 - late]).toHaveLength(0);
        peers[late].setLocalStream(mics[late].stream);
      }
      await vi.waitFor(() => expect(sinks.filter(Boolean)).toHaveLength(2), {
        timeout: 3000,
      });
      const stats = new VoiceStats();
      const connections = peers.map((sync, i) =>
        sync.getVoicePeers().get(peers[1 - i].myId),
      );
      await wait(400);
      for (const peer of connections) await stats.sample(peer);
      await wait(1200);
      for (const [i, blocks] of received.entries()) {
        expect(streams[i]).toHaveLength(1);
        expect(streams[i][0].id).toBe(peers[1 - i].myId);
        expect(streams[i][0].stream).not.toBe(mics[i].stream);
        const frames = blocks.slice(30);
        const report = await stats.sample(connections[i]);
        expect(report.received).toBeGreaterThan(0);
        expect(report.sent).toBeGreaterThan(0);
        const hz = i === 0 ? 700 : 400;
        const correct = frames.filter((f) => Math.abs(f - hz) <= 105).length;
        const silent = frames.filter((f) => !f).length;
        console.log(
          `Peer ${i + 1} · ${correct}/${frames.length} blocks near ${hz} Hz · ${silent} silent · ${moves[i]} movement updates · ${report.lost} packets lost · ${report.jitterMs} ms jitter · ${report.concealedSamples} concealed samples`,
        );
        expect(frames.length).toBeGreaterThan(100);
        expect(correct / frames.length).toBeGreaterThan(0.9);
        expect(silent / frames.length).toBeLessThan(0.03);
      }
    } finally {
      clearInterval(timer);
      for (const sink of sinks) sink?.stop();
      for (const mic of mics) mic.stream.getTracks()[0].stop();
      for (const sync of peers) {
        sync.disconnect();
        sync.doc.destroy();
      }
      await wait(50);
      vi.unstubAllGlobals();
    }
  },
);

it.each(["atrium", "court", "range", "lab"])(
  "keeps late speech reflections low in the %s",
  async (zone) => {
    const ctx = new OfflineAudioContext(2, rate * 4, rate);
    const room = new RoomAcoustics(ctx, ctx.destination);
    room.world = { zoneAt: () => zone, blocked: () => false };
    ctx.listener.positionY.value = 1.6;
    room.listen([0, 1.6, 0]);
    const speaker = room.source([0, 1.6, -10], { meter: ctx.createAnalyser() });
    const click = ctx.createBufferSource();
    const impulse = ctx.createBuffer(1, 4800, rate);
    impulse.getChannelData(0)[0] = 0.5;
    click.buffer = impulse;
    click.connect(speaker.input);
    click.start(0.15);
    const response = await ctx.startRendering();
    let early = 0,
      late = 0;
    for (let ear = 0; ear < 2; ear++) {
      const data = response.getChannelData(ear);
      const start = data.findIndex((x) => Math.abs(x) > 0.0001);
      expect(start).toBeGreaterThanOrEqual(0);
      for (let i = start; i < data.length; i++) {
        if (i - start < 0.05 * rate) early += data[i] ** 2;
        else late += data[i] ** 2;
      }
    }
    const db = 10 * Math.log10(late / early);
    console.log(
      `${zone} · 10 m · energy after 50 ms relative to early speech ${db.toFixed(1)} dB`,
    );
    expect(db).toBeLessThan(-18);
  },
);

it("keeps a continuous voice steady as the speaker moves away and back", async () => {
  const ctx = new OfflineAudioContext(2, rate * 2, rate);
  const room = new RoomAcoustics(ctx, ctx.destination);
  const listener = [0, 1.6, 0];
  ctx.listener.positionY.value = listener[1];
  room.listen(listener);
  const speaker = room.source([0, 1.6, -2], { meter: ctx.createAnalyser() });
  const oscillator = ctx.createOscillator();
  oscillator.frequency.value = 500;
  oscillator.connect(speaker.input);
  oscillator.start();
  // At the game's 20 Hz listener cadence, travel from 2 m to 10 m and back.
  // Schedule the same AudioParam targets ahead of time for offline rendering.
  let time = 0;
  Object.defineProperty(ctx, "currentTime", {
    configurable: true,
    get: () => time,
  });
  for (let step = 1; step < 40; step++) {
    time = step / 20;
    speaker.move([0, 1.6, -10 + 0.4 * Math.abs(20 - step)]);
    room.listen(listener);
  }
  delete ctx.currentTime;
  const data = (await ctx.startRendering()).getChannelData(0);
  const levels = [];
  let cycles = 0;
  for (let i = rate / 10; i < data.length; i += rate / 100) {
    const block = data.subarray(i, i + rate / 100);
    levels.push(
      Math.sqrt(block.reduce((sum, x) => sum + x * x, 0) / block.length),
    );
    for (let j = i; j < i + block.length; j++)
      if (data[j - 1] <= 0 && data[j] > 0) cycles++;
  }
  const change = levels
    .slice(1)
    .map((v, i) => Math.abs(20 * Math.log10(v / levels[i])));
  console.log(
    `Motion · ${levels.length} blocks · largest 10 ms change ${Math.max(...change).toFixed(1)} dB`,
  );
  expect(Math.min(...levels)).toBeGreaterThan(0.03);
  expect(Math.max(...levels)).toBeGreaterThan(3 * Math.min(...levels));
  expect(Math.max(...change)).toBeLessThan(3);
  expect(Math.abs(cycles - 950)).toBeLessThan(3);
});
