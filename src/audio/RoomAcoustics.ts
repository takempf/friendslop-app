import type { Zone } from "@/level/layout";

// Representative round trips in metres from the play area to hard surfaces.
// At the range the firing line is 12 m from the entrance and 60 m from the stop.
const rooms = {
  atrium: { decay: 1.45, ceiling: 17, side: 16, rear: 20, far: 33 },
  court: { decay: 2.55, ceiling: 21, side: 23, rear: 36, far: 55 },
  range: { decay: 3.25, ceiling: 21, side: 28, rear: 24, far: 120 },
  lab: { decay: 3.8, ceiling: 45, side: 36, rear: 28, far: 90 },
};

// A fixed seed gives each ear a different diffuse field without changing
// the sound of the room on every visit. High frequencies die away first.
function fillTail(
  channel: Float32Array,
  rate: number,
  start: number,
  seed: number,
) {
  const pole = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate);
  const bass = pole(130),
    mid = pole(1600),
    treble = pole(6500);
  const decay = Math.exp(Math.log(0.001) / channel.length);
  let low = 0,
    body = 0,
    high = 0,
    envelope = 1,
    energy = 0;
  for (let i = start; i < channel.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const noise = seed / 2147483648;
    high += (noise - high) * treble;
    body += (noise - body) * mid;
    low += (noise - low) * bass;
    const rise = Math.min(1, (i - start) / (rate * 0.032));
    const sample = (body - low + (high - body) * envelope) * envelope * rise;
    channel[i] = sample;
    energy += sample * sample;
    envelope *= decay;
  }
  // Calibrate by energy so the reverb level is independent of device rate.
  const scale = 0.46 / Math.sqrt(energy);
  for (let i = start; i < channel.length; i++) channel[i] *= scale;
}

function impulse(ctx: AudioContext, zone: Zone) {
  const { decay, ceiling, side, rear, far } = rooms[zone];
  const rate = ctx.sampleRate;
  const frames = (metres: number) => Math.round((rate * metres) / 343);
  const buffer = ctx.createBuffer(2, Math.ceil(rate * decay), rate);
  for (let ear = 0; ear < 2; ear++) {
    const channel = buffer.getChannelData(ear);
    fillTail(channel, rate, frames(side * 0.65), 9157 + ear * 673);
    // The floor path is calculated per source. Stagger wall returns between ears
    // and soften the more distant reflections with a short low-pass impulse.
    function reflect(path: number, level: number, cutoff: number) {
      const pole = Math.exp((-2 * Math.PI * cutoff) / rate);
      const offset = frames(path);
      for (let i = offset; level > 0.00001; i++) {
        channel[i] += level * (1 - pole);
        level *= pole;
      }
    }

    reflect(ceiling, 0.24, 6000);
    reflect(rear + ear * 0.06, 0.19, 4400);
    reflect(side - 2.5 + ear * 0.2, ear ? 0.14 : 0.29, 5500);
    reflect(side + 2.5 - ear * 0.2, ear ? 0.27 : 0.13, 5100);
    reflect(far + ear * 0.12, 0.125, 2400);
  }
  return buffer;
}

// Stay linear on individual attacks. The input gain leaves room for up to
// four coincident peaks before the waveshaper clamps its input to [-1, 1].
function peakGuard(ctx: AudioContext, output: AudioNode) {
  const input = ctx.createGain();
  input.gain.value = 0.25;
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = (i - 2048) / 512;
    const excess = Math.abs(x) - 0.7;
    curve[i] =
      excess <= 0 ? x : Math.sign(x) * (0.7 + 0.24 * Math.tanh(excess / 0.24));
  }
  shaper.curve = curve;
  input.connect(shaper);
  shaper.connect(output);
  return input;
}

export type Position = [number, number, number];
export interface AcousticWorld {
  zoneAt(position: Position): Zone;
  blocked(listener: Position, source: Position): boolean;
}

const speed = 343;
const reference = 2;

// All world sources use this path, including speech. The direct wave and
// the floor image travel independently. Later reflections share the room IR.
export class RoomAcoustics {
  private readonly ctx: AudioContext;
  private readonly mix: AudioNode;
  private readonly returns = new Map<Zone, ConvolverNode>();
  private readonly sources = new Set<() => void>();
  private listener: Position = [0, 0, 0];
  world?: AcousticWorld;

  constructor(ctx: AudioContext, output: AudioNode) {
    this.ctx = ctx;
    this.mix = peakGuard(ctx, output);
    for (const zone of Object.keys(rooms) as Zone[]) {
      const node = ctx.createConvolver();
      node.normalize = false;
      node.buffer = impulse(ctx, zone);
      node.connect(this.mix);
      this.returns.set(zone, node);
    }
  }

  listen(position: Position) {
    this.listener = position;
    for (const update of this.sources) update();
  }

  source(position: Position, meter?: AnalyserNode) {
    const ctx = this.ctx;
    const input = ctx.createBiquadFilter();
    input.type = "lowpass";
    input.channelCount = 1;
    input.channelCountMode = "explicit";
    input.Q.value = -3;
    const transmission = ctx.createGain();
    const direct = ctx.createDelay(0.5);
    const floor = ctx.createDelay(0.5);
    const reflection = ctx.createGain();
    const send = ctx.createGain();
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = reference;
    input.connect(transmission);
    transmission.connect(direct);
    direct.connect(panner);
    transmission.connect(floor);
    floor.connect(reflection);
    reflection.connect(panner);
    if (meter) {
      panner.connect(meter);
      meter.connect(this.mix);
    } else panner.connect(this.mix);
    direct.connect(send);

    let room: Zone | undefined;
    let blocked = false;
    let nextCheck = 0;
    let lastSource: Position | undefined;
    let lastListener: Position | undefined;
    const set = (param: AudioParam, value: number) => {
      if (room === undefined) param.value = value;
      else param.setTargetAtTime(value, ctx.currentTime, 0.035);
    };
    const update = () => {
      const [x, y, z] = position;
      const [lx, ly, lz] = this.listener;
      const moved =
        !lastSource ||
        !lastListener ||
        lastSource[0] !== x ||
        lastSource[1] !== y ||
        lastSource[2] !== z ||
        lastListener[0] !== lx ||
        lastListener[1] !== ly ||
        lastListener[2] !== lz;
      if (!moved && ctx.currentTime < nextCheck) return;
      const zone = this.world?.zoneAt(position) ?? "atrium";
      const wasBlocked = blocked;
      const distance = Math.hypot(x - lx, y - ly, z - lz);
      if (ctx.currentTime >= nextCheck || zone !== room) {
        blocked =
          distance > 0.4 && !!this.world?.blocked(this.listener, position);
        nextCheck = ctx.currentTime + 0.18;
      }
      if (!moved && wasBlocked === blocked && zone === room) return;
      lastListener = this.listener;
      lastSource = position;
      set(panner.positionX, x);
      set(panner.positionY, y);
      set(panner.positionZ, z);
      set(
        input.frequency,
        blocked ? 900 : Math.max(1800, 20000 * Math.exp(-distance * 0.018)),
      );
      set(transmission.gain, blocked ? 0.25 : 1);
      set(direct.delayTime, Math.min(0.5, distance / speed));
      // Mirror the source across the floor. Fade out the image when the
      // source touches the floor, or the direct path leaves its room.
      const image = Math.hypot(x - lx, y + ly, z - lz);
      const sameRoom = zone === (this.world?.zoneAt(this.listener) ?? "atrium");
      set(floor.delayTime, Math.min(0.5, image / speed));
      set(
        reflection.gain,
        sameRoom && !blocked && y > 0 && ly > 0
          ? (0.32 * Math.min(1, y * 4) * Math.max(reference, distance)) /
              Math.max(reference, image)
          : 0,
      );
      // Diffuse sound falls off more slowly than the direct wave. Keep
      // the original room's decay when listening through an opening.
      set(
        send.gain,
        (sameRoom ? 0.62 : 0.38) /
          (1 + 0.2 * Math.max(0, distance - reference)),
      );
      if (zone !== room) {
        if (room) send.disconnect();
        send.connect(this.returns.get(zone)!);
        room = zone;
      }
    };
    update();
    this.sources.add(update);
    return {
      input,
      move(next: Position) {
        position = next;
      },
      release: () => {
        this.sources.delete(update);
        input.disconnect();
        // Delay and convolution nodes keep their queued audio after the
        // last upstream node disconnects. Do not cut their outputs short.
      },
    };
  }
}
