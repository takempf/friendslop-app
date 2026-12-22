import type { AcousticEffect, RoomAcoustics, Position } from "./RoomAcoustics";
import clips from "@/assets/audio/range.json";
import bankUrl from "@/assets/audio/range.wav?url";
import { startup } from "@/engine/startup";

type Clip = keyof typeof clips;
interface Playback {
  rate?: number;
  intensity?: number;
  delay?: number;
  effect?: AcousticEffect;
}

// Leave headroom for overlapping hits, the room return and voice chat.
// Reserve voices for shots even when brass and long steel tails pile up.
const voices = {
  shots: 10,
  // A sustained CMP burst into steel can occupy 18 ringing voices.
  localHits: 18,
  hits: 18,
  brass: 16,
  actions: 4,
  bumps: 8,
  basketball: 12,
  blasts: 6,
  handling: 6,
  scores: 4,
  menu: 3,
};
// Full-strength targets for the loudest K-weighted 80 ms, in dBFS.
// The SMG fires most often. Give each round a little less weight.
type Mix = [group: keyof typeof voices, targetDb: number];
const mix: Record<Clip, Mix> = {
  pistol: ["shots", -20],
  rifle: ["shots", -19],
  heavy: ["shots", -12.5],
  smg: ["shots", -21.5],
  brass: ["brass", -33],
  slide: ["actions", -27],
  bolt: ["actions", -27],
  concrete: ["hits", -25],
  plywood: ["hits", -25],
  steel: ["hits", -25],
  ceramic: ["hits", -23],
  shatter: ["hits", -23],
  glass: ["hits", -25],
  soft: ["hits", -26],
  splinter: ["hits", -24],
  clatter: ["bumps", -26],
  drum: ["bumps", -25],
  metal: ["bumps", -26],
  padded: ["bumps", -24],
  splash: ["bumps", -25],
  stone: ["bumps", -26],
  timber: ["bumps", -24],
  tink: ["bumps", -28],
  floor: ["basketball", -21.5],
  rim: ["basketball", -20.5],
  backboard: ["basketball", -20.5],
  explosion: ["blasts", -9],
  throw: ["handling", -26],
  basket: ["scores", -20],
  menu: ["menu", -29],
};

/** One shared, decoded mono WAV. The cue sheet uses seconds so the browser
 * can resample the entire bank to the output device's native rate. */
export class RangeSounds {
  private readonly ctx: AudioContext;
  private readonly room: RoomAcoustics;
  private buffer?: AudioBuffer;
  private readonly last: Partial<Record<Clip, number>> = {};
  private readonly available = { ...voices };

  constructor(ctx: AudioContext, room: RoomAcoustics) {
    this.ctx = ctx;
    this.room = room;
  }

  async load() {
    const progress = startup;
    progress?.audio("loading");
    try {
      const response = await fetch(bankUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let data = response;
      if (progress && response.body && typeof TransformStream !== "undefined") {
        const total = Number(response.headers.get("Content-Length"));
        let loaded = 0;
        data = new Response(
          response.body.pipeThrough(
            new TransformStream({
              transform(chunk, controller) {
                loaded += chunk.byteLength;
                progress.audio("loading", loaded, total);
                controller.enqueue(chunk);
              },
            }),
          ),
        );
      }
      const samples = await data.arrayBuffer();
      progress?.audio("decoding", samples.byteLength);
      this.buffer = await this.ctx.decodeAudioData(samples);
      progress?.audio("ready");
    } catch (error) {
      progress?.audio("fallback");
      console.warn(
        "Using synthesized range audio. Sample bank unavailable.",
        error,
      );
    }
  }

  /** False means the caller should use its synthesized fallback. */
  play(clip: Clip, destination: Position | AudioNode, options: Playback = {}) {
    if (!this.buffer) return false;
    const { rate = 1, intensity = 1, delay = 0 } = options;
    const [category, targetDb] = mix[clip];
    const group = options.effect === "hit" ? "localHits" : category;
    if (!this.available[group]) return true;
    const variants = clips[clip];
    let index = 0;
    if (variants.length > 1) {
      const last = this.last[clip];
      index = Math.floor(
        Math.random() * (variants.length - (last === undefined ? 0 : 1)),
      );
      if (last !== undefined && index >= last) index++;
      this.last[clip] = index;
    }
    const [offset, duration, recordedDb] = variants[index];
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    // Menu sounds go straight to the dry bus, independent of the listener.
    const emitter = Array.isArray(destination)
      ? this.room.source(destination, options)
      : { input: destination, release: undefined };
    // Normalize the take first so impact speed and distance still matter.
    gain.gain.value = 10 ** ((targetDb - recordedDb) / 20) * intensity;
    source.connect(gain);
    gain.connect(emitter.input);
    this.available[group]--;
    source.onended = () => {
      this.available[group]++;
      source.disconnect();
      gain.disconnect();
      emitter.release?.();
    };
    const when = ctx.currentTime + delay;
    source.start(when, offset);
    source.stop(when + duration / rate);
    return true;
  }
}
