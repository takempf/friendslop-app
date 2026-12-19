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
};
type Mix = [group: keyof typeof voices, gain: number];
const mix: Record<Clip, Mix> = {
  pistol: ["shots", 1.34],
  rifle: ["shots", 1.54],
  smg: ["shots", 1.18],
  brass: ["brass", 0.19],
  slide: ["actions", 0.24],
  bolt: ["actions", 0.26],
  concrete: ["hits", 0.22],
  plywood: ["hits", 0.24],
  steel: ["hits", 0.21],
  ceramic: ["hits", 0.31],
  shatter: ["hits", 0.31],
  glass: ["hits", 0.215],
  soft: ["hits", 0.25],
  splinter: ["hits", 0.28],
  clatter: ["bumps", 0.29],
  drum: ["bumps", 0.31],
  metal: ["bumps", 0.24],
  padded: ["bumps", 0.32],
  splash: ["bumps", 0.34],
  stone: ["bumps", 0.27],
  timber: ["bumps", 0.28],
  tink: ["bumps", 0.22],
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
    const [group, level] = mix[clip];
    if (this.active[group] >= voices[group]) return true;
    const variants = clips[clip];
    const last = this.last[clip];
    let index = Math.floor(
      Math.random() * (variants.length - (last === undefined ? 0 : 1)),
    );
    if (last !== undefined && index >= last) index++;
    this.last[clip] = index;
    const [offset, duration] = variants[index];
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    const emitter = this.room.source(position);
    gain.gain.value = level * intensity;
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
