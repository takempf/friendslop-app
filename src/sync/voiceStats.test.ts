import { expect, it, vi } from "vitest";
import { VoiceStats, type VoicePeer } from "./voiceStats";

it("measures loss, concealment, jitter and levels on the active stream across renegotiation", async () => {
  const stats = new VoiceStats();
  let ssrc = 12;
  let t = 1;
  const peer: VoicePeer = {
    getStats: (cb) => {
      const rows = [
        { type: "local-candidate" as const, address: "private-address" },
        {
          type: "inbound-rtp" as const,
          kind: "video",
          packetsReceived: 300 * t,
        },
        {
          type: "inbound-rtp" as const,
          kind: "audio",
          ssrc: 1,
          packetsReceived: 0,
        },
        {
          type: "inbound-rtp" as const,
          mediaType: "audio",
          ssrc,
          packetsReceived: 48 * t,
          packetsLost: 2 * t,
          packetsDiscarded: t,
          concealedSamples: 1920 * t,
          totalSamplesReceived: 48000 * t,
          concealmentEvents: t,
          jitter: 0.015,
          jitterBufferDelay: 1920 * t,
          jitterBufferEmittedCount: 48000 * t,
          totalSamplesDuration: t,
          totalAudioEnergy: 0.25 * t,
          trackIdentifier: "private-track",
        },
        {
          type: "outbound-rtp" as const,
          kind: "audio",
          ssrc: 9,
          packetsSent: 50 * t,
        },
        {
          type: "remote-inbound-rtp" as const,
          kind: "audio",
          ssrc: 9,
          roundTripTime: 0.045,
        },
      ];
      cb(null, rows);
    },
  };
  expect((await stats.sample(peer)).lost).toBeUndefined();
  t++;
  const next = await stats.sample(peer);
  expect(next).toMatchObject({
    received: 48,
    sent: 50,
    lost: 2,
    discarded: 1,
    concealedSamples: 1920,
    totalSamples: 48000,
    concealmentEvents: 1,
    jitterMs: 15,
    bufferMs: 40,
    roundTripMs: 45,
    receivedRms: 0.5,
  });
  expect(JSON.stringify(next)).not.toContain("private");
  ssrc++;
  t++;
  expect((await stats.sample(peer)).received).toBeUndefined();
  t = 0;
  expect((await stats.sample(peer)).concealedSamples).toBeUndefined();
});

it("bounds missing callbacks and handles a closed connection without reporting clean audio", async () => {
  vi.useFakeTimers();
  try {
    const stats = new VoiceStats();
    const stalled = stats.sample({ getStats() {} });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await stalled).toEqual({ unavailable: true });
    expect(
      await stats.sample({
        getStats() {
          throw Error("closed");
        },
      }),
    ).toEqual({ unavailable: true });
  } finally {
    vi.useRealTimers();
  }
});
