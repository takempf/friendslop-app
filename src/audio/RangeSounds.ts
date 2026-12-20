import type { RoomAcoustics, Position } from "./RoomAcoustics";
import clips from "./range.json";
import bankUrl from "./range.wav?url";

type Clip = keyof typeof clips;

// Leave headroom for overlapping hits, the room return and voice chat.
// Reserve voices for shots even when brass and long steel tails pile up.
const voices = {
  shots: 10,
  hits: 18,
  brass: 16,
  actions: 4,
  bumps: 8,
  basketball: 12,
};
// Full-strength targets for the loudest K-weighted 80 ms, in dBFS.
// The SMG fires most often. Give each round a little less weight.
type Mix = [group: keyof typeof voices, targetDb: number];
const mix: Record<Clip, Mix> = {
  pistol: ["shots", -20],
  rifle: ["shots", -19],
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
};

/** One shared, decoded mono WAV. The cue sheet uses seconds so the browser
 * can resample the entire bank to the output device's native rate. */
export class RangeSounds {
  private readonly ctx: AudioContext;
  private readonly room: RoomAcoustics;
  private buffer?: AudioBuffer;
  private readonly last: Partial<Record<Clip, number>> = {};
  private readonly active = {
    shots: 0,
    hits: 0,
    brass: 0,
    actions: 0,
    bumps: 0,
    basketball: 0,
  };

  constructor(ctx: AudioContext, room: RoomAcoustics) {
    this.ctx = ctx;
    this.room = room;
  }

  async load() {
    try {
      const response = await fetch(bankUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.buffer = await this.ctx.decodeAudioData(
        await response.arrayBuffer(),
      );
    } catch (error) {
      console.warn(
        "Using synthesized range audio. Sample bank unavailable.",
        error,
      );
    }
  }

  /** False means the caller should use its synthesized fallback. */
  play(clip: Clip, position: Position, rate = 1, intensity = 1) {
    if (!this.buffer) return false;
    const [group, targetDb] = mix[clip];
    if (this.active[group] >= voices[group]) return true;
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
    const emitter = this.room.source(position);
    // Normalize the take first so impact speed and distance still matter.
    gain.gain.value = 10 ** ((targetDb - recordedDb) / 20) * intensity;
    source.connect(gain);
    gain.connect(emitter.input);
    this.active[group]++;
    source.onended = () => {
      this.active[group]--;
      source.disconnect();
      gain.disconnect();
      emitter.release();
    };
    const when = ctx.currentTime;
    source.start(when, offset);
    source.stop(when + duration / rate);
    return true;
  }
}
