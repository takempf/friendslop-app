// The public simple-peer stats callback returns a flat array. Never export
// whole reports (ICE addresses, certificates, device and track identifiers).
type MediaStats = Partial<
  RTCInboundRtpStreamStats & RTCOutboundRtpStreamStats
> & {
  mediaType?: string;
  roundTripTime?: number;
};

export interface VoicePeer {
  getStats(callback: (error: unknown, reports: MediaStats[]) => void): void;
}

function read(peer: VoicePeer) {
  return new Promise<MediaStats[] | undefined>((resolve) => {
    // A connection can close without calling back.
    const timeout = setTimeout(resolve, 900);
    try {
      peer.getStats((error, reports) => {
        clearTimeout(timeout);
        resolve(error ? undefined : reports);
      });
    } catch {
      clearTimeout(timeout);
      resolve(undefined);
    }
  });
}

function delta(current?: number, previous?: number) {
  if (current !== undefined && previous !== undefined && current >= previous)
    return current - previous;
}

function ms(seconds?: number) {
  if (seconds !== undefined) return Math.round(seconds * 1000);
}

// Compare consecutive reports from the same stream only. Missing statistics
// and the initial baseline stay absent, so they can't look like zero loss.
export class VoiceStats {
  private previous = new WeakMap<VoicePeer, MediaStats[]>();

  async sample(peer: VoicePeer) {
    const reports = await read(peer);
    if (!reports) {
      this.previous.delete(peer);
      return { unavailable: true };
    }
    const audio = reports.filter(
      (row) => (row.kind ?? row.mediaType) === "audio",
    );
    const last = this.previous.get(peer);
    this.previous.set(peer, audio);
    const previous = (row?: MediaStats) =>
      last?.find((old) => old.type === row?.type && old.ssrc === row?.ssrc);
    // A delayed microphone grant can leave an idle transceiver ahead of the
    // real one. Prefer the stream whose packet counter advanced this interval.
    function active(type: string, counter: "packetsReceived" | "packetsSent") {
      const streams = audio.filter((row) => row.type === type);
      return (
        streams.find(
          (row) => (row[counter] ?? 0) > (previous(row)?.[counter] ?? 0),
        ) ??
        streams.find((row) => row[counter]) ??
        streams[0]
      );
    }
    const rx = active("inbound-rtp", "packetsReceived");
    const tx = active("outbound-rtp", "packetsSent");
    const prev = previous(rx);
    const sent = previous(tx);
    const buffered = delta(rx?.jitterBufferDelay, prev?.jitterBufferDelay);
    const emitted = delta(
      rx?.jitterBufferEmittedCount,
      prev?.jitterBufferEmittedCount,
    );
    const energy = delta(rx?.totalAudioEnergy, prev?.totalAudioEnergy);
    const duration = delta(
      rx?.totalSamplesDuration,
      prev?.totalSamplesDuration,
    );
    return {
      receiving: !!rx,
      sending: !!tx,
      sent: delta(tx?.packetsSent, sent?.packetsSent),
      received: delta(rx?.packetsReceived, prev?.packetsReceived),
      lost: delta(rx?.packetsLost, prev?.packetsLost),
      discarded: delta(rx?.packetsDiscarded, prev?.packetsDiscarded),
      concealedSamples: delta(rx?.concealedSamples, prev?.concealedSamples),
      totalSamples: delta(rx?.totalSamplesReceived, prev?.totalSamplesReceived),
      concealmentEvents: delta(rx?.concealmentEvents, prev?.concealmentEvents),
      jitterMs: ms(rx?.jitter),
      bufferMs:
        emitted && buffered !== undefined ? ms(buffered / emitted) : undefined,
      roundTripMs: ms(
        audio.find(
          (row) => row.type === "remote-inbound-rtp" && row.ssrc === tx?.ssrc,
        )?.roundTripTime,
      ),
      receivedRms:
        duration && energy !== undefined
          ? Math.sqrt(energy / duration)
          : undefined,
      sentLevel: audio.find((row) => row.type === "media-source")?.audioLevel,
    };
  }
}
