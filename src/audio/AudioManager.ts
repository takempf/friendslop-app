import { isStone, type ImpactSurface } from "@/level/impactSurface";
import type { Bump } from "./CollisionSounds";
import type { HandlingSound } from "./handling";
import { RangeSounds } from "./RangeSounds";
import {
  RoomAcoustics,
  type AcousticEffect,
  type AcousticWorld,
  type Position,
} from "./RoomAcoustics";

// Synthesized attacks calibrated against the sample bank's 80 ms levels.
const weaponVolume = {
  pistol: 0.52,
  rifle: 0.55,
  smg: 0.42,
};

/**
 * Convert a linear slider value to a perceptual gain using a quadratic curve.
 * Each equal slider distance maps to roughly equal perceived loudness change.
 * @param sliderValue  0–100 for master, 0–200 for per-peer
 * @returns gain multiplier (0 at 0, 1.0 at 100, 4.0 at 200)
 */
function perceptualGain(sliderValue: number): number {
  return Math.pow(sliderValue / 100, 2);
}

class AudioManager {
  private ctx: AudioContext | null = null;
  private rangeSounds?: RangeSounds;
  private nextBlast = 0;

  private acoustics?: RoomAcoustics;
  private dryGain: GainNode | null = null;

  private analyserMic: AnalyserNode | null = null;
  private analyserOut: AnalyserNode | null = null;
  private micDataArray: Uint8Array | null = null;
  private outDataArray: Uint8Array | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micDestination: MediaStreamAudioDestinationNode | null = null;
  private micRequest = 0;
  private localStream: MediaStream | null = null;
  // Device the next microphone opens with when no device is named.
  private inputDevice = "default";

  // Master output gain (controlled by global volume slider)
  private masterGain: GainNode | null = null;
  private _masterVolume: number = 100; // slider value 0–100
  private _masterMuted: boolean = false;
  private _micMuted: boolean = false;

  // Remote player audio graph: clientId -> nodes
  private remotePeers = new Map<
    number,
    {
      source: MediaStreamAudioSourceNode;
      spatial?: ReturnType<RoomAcoustics["source"]>;
      gain: GainNode;
      analyser: AnalyserNode;
      dataArray: Uint8Array;
      audioEl: HTMLAudioElement; // Fix for Chrome bug 933677
      _volume: number; // slider value 0–200
      _muted: boolean;
    }
  >();

  public async init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
      return;
    }
    this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }

    this.analyserOut = this.ctx.createAnalyser();
    this.analyserOut.fftSize = 256;
    this.outDataArray = new Uint8Array(this.analyserOut.frequencyBinCount);

    this.acoustics = new RoomAcoustics(this.ctx, this.analyserOut);
    this.dryGain = this.ctx.createGain();
    this.dryGain.gain.value = 0.6;
    this.dryGain.connect(this.analyserOut);

    // Master gain sits between analyserOut and destination
    this.masterGain = this.ctx.createGain();
    this.analyserOut.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.rangeSounds = new RangeSounds(this.ctx, this.acoustics);
    // Join immediately. The existing synth covers shots during loading.
    void this.rangeSounds.load();
  }

  public async getLocalStream(deviceId?: string): Promise<MediaStream> {
    const request = ++this.micRequest;
    const ctx = this.ctx;
    if (!ctx) throw new Error("Initialize audio before opening a microphone");
    if (ctx.state === "suspended") await ctx.resume();
    // A remembered device may have been unplugged since it was chosen, so
    // prefer it without failing. A device picked just now must open.
    const device = deviceId ?? this.inputDevice;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(device !== "default"
          ? { deviceId: deviceId ? { exact: device } : { ideal: device } }
          : {}),
      },
    });
    if (request !== this.micRequest) {
      stream.getTracks().forEach((t) => t.stop());
      throw new DOMException("Microphone request superseded", "AbortError");
    }
    for (const track of stream.getAudioTracks())
      track.enabled = !this._micMuted;

    // Keep a single outgoing track across device switches. Let the capture
    // device handle gain once, without another boost or compressor.
    let source: MediaStreamAudioSourceNode;
    try {
      source = ctx.createMediaStreamSource(stream);
      if (!this.micDestination) {
        this.micDestination = ctx.createMediaStreamDestination();
        this.micDestination.channelCount = 1;
        this.analyserMic = ctx.createAnalyser();
        this.analyserMic.fftSize = 256;
        this.micDataArray = new Uint8Array(this.analyserMic.frequencyBinCount);
      }
      source.connect(this.analyserMic!);
      source.connect(this.micDestination);
    } catch (error) {
      stream.getTracks().forEach((t) => t.stop());
      if (!this.micSource) this.stopLocalStream();
      throw error;
    }
    this.micSource?.disconnect();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = stream;
    this.micSource = source;
    return this.micDestination.stream;
  }

  public stopLocalStream() {
    this.micRequest++;
    this.micSource?.disconnect();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.micDestination?.stream.getTracks().forEach((t) => t.stop());
    this.localStream = this.micSource = this.micDestination = null;
    this.analyserMic = this.micDataArray = null;
  }

  public async enumerateDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return [];
    }
    // Attempting to ask for permission so device labels are not blank, if not already granted.
    try {
      if (!this.localStream) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        stream.getTracks().forEach((t) => t.stop()); // close immediately, just unlocking permissions
      }
    } catch {
      // User blocked or no mic available
    }
    return await navigator.mediaDevices.enumerateDevices();
  }

  public async setInputDevice(deviceId: string) {
    if (this.micDestination) await this.getLocalStream(deviceId);
    this.inputDevice = deviceId;
  }

  public async setOutputDevice(deviceId: string) {
    if (!this.ctx) return;

    // Route Spatial Audio context to chosen speaker (standard in modern browsers)
    // @ts-expect-error - setSinkId might not be correctly typed in standard DOM lib yet
    if (typeof this.ctx.setSinkId === "function") {
      // @ts-expect-error - setSinkId is relatively new and often missing from standard DOM types
      await this.ctx.setSinkId(deviceId);
    } else {
      console.warn(
        "AudioContext.setSinkId not supported in this browser. Output routing is unavailable.",
      );
    }
  }

  public getVolumes() {
    let mic = 0;
    let out = 0;

    if (this.analyserMic && this.micDataArray) {
      // @ts-expect-error TS library mismatch
      this.analyserMic.getByteTimeDomainData(this.micDataArray);
      let sum = 0;
      for (let i = 0; i < this.micDataArray.length; i++) {
        const v = (this.micDataArray[i] - 128) / 128;
        sum += v * v;
      }
      mic = Math.sqrt(sum / this.micDataArray.length);
    }

    if (this.analyserOut && this.outDataArray) {
      // @ts-expect-error TS library mismatch
      this.analyserOut.getByteTimeDomainData(this.outDataArray);
      let sum = 0;
      for (let i = 0; i < this.outDataArray.length; i++) {
        const v = (this.outDataArray[i] - 128) / 128;
        sum += v * v;
      }
      out = Math.sqrt(sum / this.outDataArray.length);
    }

    return { mic, out };
  }

  public playTestSound() {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 440 + Math.random() * 200; // random beep
    const gain = this.ctx.createGain();

    osc.connect(gain);
    gain.connect(this.dryGain!); // Test sound output to dry gain directly

    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.3, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

    osc.start(now);
    osc.stop(now + 0.6);
  }

  public getPeerCount(): number {
    return this.remotePeers.size;
  }

  public getVoiceState() {
    const track = this.localStream?.getAudioTracks()[0];
    const settings = track?.getSettings();
    const levels = this.getPeerVolumes();
    return {
      context: this.ctx?.state,
      audioTime: this.ctx?.currentTime,
      sampleRate: this.ctx?.sampleRate,
      outputMuted: this._masterMuted,
      outputVolume: this._masterVolume,
      mic: track && {
        state: track.readyState,
        muted: track.muted,
        enabled: track.enabled,
        level: this.getVolumes().mic,
        sampleRate: settings?.sampleRate,
        echoCancellation: settings?.echoCancellation,
        noiseSuppression: settings?.noiseSuppression,
        autoGainControl: settings?.autoGainControl,
      },
      playback: Array.from(this.remotePeers, ([id, peer]) => {
        const remote = peer.source.mediaStream?.getAudioTracks()[0];
        return {
          id,
          track: remote?.readyState,
          trackMuted: remote?.muted,
          muted: peer._muted,
          volume: peer._volume,
          level: levels[id],
          spatial: peer.spatial?.status(),
        };
      }),
    };
  }

  public getPeerVolumes(): Record<number, number> {
    const volumes: Record<number, number> = {};
    for (const [clientId, peer] of this.remotePeers.entries()) {
      if (peer.analyser && peer.dataArray) {
        // @ts-expect-error TS library mismatch
        peer.analyser.getByteTimeDomainData(peer.dataArray);
        let sum = 0;
        for (let i = 0; i < peer.dataArray.length; i++) {
          const v = (peer.dataArray[i] - 128) / 128;
          sum += v * v;
        }
        volumes[clientId] = Math.sqrt(sum / peer.dataArray.length);
      } else {
        volumes[clientId] = 0;
      }
    }
    return volumes;
  }

  public bindWorld(world: AcousticWorld) {
    const acoustics = this.acoustics;
    if (!acoustics) return;
    acoustics.world = world;
    return () => {
      if (acoustics.world === world) acoustics.world = undefined;
    };
  }

  public addRemoteStream(clientId: number, stream: MediaStream) {
    if (
      !this.ctx ||
      stream === this.micDestination?.stream ||
      stream === this.localStream
    )
      return;
    const current = this.remotePeers.get(clientId);
    if (current?.audioEl.srcObject === stream) return;
    const source = this.ctx.createMediaStreamSource(stream);
    if (current) {
      current.source.disconnect();
      current.source = source;
      source.connect(current.gain);
      current.audioEl.srcObject = stream;
      return;
    }
    const gain = this.ctx.createGain();
    source.connect(gain);

    // Chrome requires MediaStream to be attached to a playing HTML audio element to prevent silence
    const audioEl = new Audio();
    audioEl.srcObject = stream;
    audioEl.autoplay = true;
    audioEl.muted = true; // Prevent DOM echo (Web Audio API handles the real output)
    audioEl.play().catch(console.warn);

    // Create an analyser for this peer
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 256;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    // Wait for the first world position before connecting the speaker.
    this.remotePeers.set(clientId, {
      source,
      gain,
      analyser,
      dataArray,
      audioEl,
      _volume: 100,
      _muted: false,
    });
  }

  public removeRemoteStream(clientId: number) {
    const peer = this.remotePeers.get(clientId);
    if (peer) {
      peer.source.disconnect();
      peer.gain.disconnect();
      peer.spatial?.release();
      peer.audioEl.srcObject = null;
      peer.analyser.disconnect();
      this.remotePeers.delete(clientId);
    }
  }

  public updateListener(
    position: [number, number, number],
    forward: [number, number, number],
    up: [number, number, number],
  ) {
    if (!this.ctx) return;
    this.acoustics?.listen(position);
    const listener = this.ctx.listener;

    if (listener.positionX) {
      const now = this.ctx.currentTime;
      const smooth = 0.025;
      listener.positionX.setTargetAtTime(position[0], now, smooth);
      listener.positionY.setTargetAtTime(position[1], now, smooth);
      listener.positionZ.setTargetAtTime(position[2], now, smooth);
      listener.forwardX.setTargetAtTime(forward[0], now, smooth);
      listener.forwardY.setTargetAtTime(forward[1], now, smooth);
      listener.forwardZ.setTargetAtTime(forward[2], now, smooth);
      listener.upX.setTargetAtTime(up[0], now, smooth);
      listener.upY.setTargetAtTime(up[1], now, smooth);
      listener.upZ.setTargetAtTime(up[2], now, smooth);
    } else {
      listener.setPosition(position[0], position[1], position[2]);
      listener.setOrientation(
        forward[0],
        forward[1],
        forward[2],
        up[0],
        up[1],
        up[2],
      );
    }
  }

  public updateRemotePlayer(clientId: number, position: Position) {
    const peer = this.remotePeers.get(clientId);
    if (!peer || !this.acoustics) return;
    if (peer.spatial) {
      peer.spatial.move(position);
    } else {
      peer.spatial = this.acoustics.source(position, { meter: peer.analyser });
      peer.gain.connect(peer.spatial.input);
    }
  }

  // ─── Volume & Mute Controls ────────────────────────────────────────

  /** Set master output volume. @param pct 0–100 slider value */
  public setMasterVolume(pct: number) {
    this._masterVolume = pct;
    if (this.masterGain && !this._masterMuted) {
      this.masterGain.gain.value = perceptualGain(pct);
    }
  }

  public getMasterVolume(): number {
    return this._masterVolume;
  }

  /** Mute/unmute all output */
  public setMasterMuted(muted: boolean) {
    this._masterMuted = muted;
    if (this.masterGain) {
      this.masterGain.gain.value = muted
        ? 0
        : perceptualGain(this._masterVolume);
    }
  }

  public isMasterMuted(): boolean {
    return this._masterMuted;
  }

  /** Mute/unmute the local microphone (stops transmitting audio to peers) */
  public setMicMuted(muted: boolean) {
    this._micMuted = muted;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = !muted;
      });
    }
  }

  public isMicMuted(): boolean {
    return this._micMuted;
  }

  /** Set per-peer volume. @param pct 0–200 slider value (100 = unity) */
  public setPeerVolume(clientId: number, pct: number) {
    const peer = this.remotePeers.get(clientId);
    if (!peer) return;
    peer._volume = pct;
    if (!peer._muted) {
      peer.gain.gain.value = perceptualGain(pct);
    }
  }

  public getPeerVolume(clientId: number): number {
    return this.remotePeers.get(clientId)?._volume ?? 100;
  }

  /** Mute/unmute a specific peer */
  public setPeerMuted(clientId: number, muted: boolean) {
    const peer = this.remotePeers.get(clientId);
    if (!peer) return;
    peer._muted = muted;
    peer.gain.gain.value = muted ? 0 : perceptualGain(peer._volume);
  }

  public isPeerMuted(clientId: number): boolean {
    return this.remotePeers.get(clientId)?._muted ?? false;
  }

  /**
   * Play the court recording, with synthesis for other surfaces or a missing bank.
   * @param position  World-space [x, y, z] of the ball at impact
   * @param surface   Surface material hit
   * @param impactSpeed  Ball speed (m/s) at moment of collision
   */
  public playBounceSound(
    position: [number, number, number],
    surface: "floor" | "wall" | "backboard" | "rim" | "window",
    impactSpeed: number,
  ) {
    if (!this.ctx || !this.analyserOut || !(impactSpeed > 0)) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const intensity = Math.pow(Math.min(impactSpeed / 12, 1), 1.5);
    if (intensity < 0.02) return;

    // Keep dribbles audible as the level tapers toward the hard-hit limit.
    const strength = (3 * intensity) / (1 + 2 * intensity);

    // Subtle pitch changes keep repeated dribbles from sounding identical.
    const jitter = Math.random() - 0.5;
    if (
      (surface === "floor" || surface === "rim" || surface === "backboard") &&
      this.rangeSounds?.play(surface, position, {
        rate: 1 + jitter * 0.07,
        intensity: strength,
      })
    )
      return;
    const pitchJitter = 1 + jitter * 0.16;

    const bounceGain = this.effectInput(
      position,
      undefined,
      surface === "rim" || surface === "window" ? 1800 : 800,
    );

    // --- Surface-specific synthesis ----------------------------------------

    if (surface === "floor") {
      // Hardwood floor: warm bassy thump + sub-bass + rubber slap attack
      const vol = strength * 0.27;
      // Main thump: low sine with quick pitch sweep down (rubber compression)
      const thumpFreq = (95 + intensity * 25) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        thumpFreq * 2.2,
        thumpFreq,
        0.012,
        0.28 + intensity * 0.1,
        vol * 0.85,
        bounceGain,
      );
      // Sub-bass body resonance
      this._bounceSynth_osc(
        ctx,
        now,
        "triangle",
        52 * pitchJitter,
        42 * pitchJitter,
        0.0,
        0.14,
        vol * 0.5,
        bounceGain,
      );
      // Rubber contact attack (high-passed slap)
      this._bounceSynth_noise(
        ctx,
        now,
        380 + intensity * 120,
        2.2,
        0.065 + intensity * 0.025,
        vol * 0.45,
        bounceGain,
      );
    } else if (surface === "wall") {
      // Concrete/drywall: dead, dull thud with minimal bounce character
      const vol = strength * 0.37;
      const thumpFreq = (68 + intensity * 18) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        thumpFreq * 1.8,
        thumpFreq,
        0.01,
        0.14 + intensity * 0.05,
        vol * 0.7,
        bounceGain,
      );
      // Heavy low-pass on noise for dull contact sound
      this._bounceSynth_noise(
        ctx,
        now,
        220 + intensity * 60,
        3.5,
        0.04,
        vol * 0.3,
        bounceGain,
      );
    } else if (surface === "backboard") {
      // Glass/fiberglass: hollow thud, slightly bright
      const vol = strength * 0.3;
      const thumpFreq = (110 + intensity * 30) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        thumpFreq * 2.0,
        thumpFreq,
        0.01,
        0.32 + intensity * 0.14,
        vol * 0.75,
        bounceGain,
      );
      // Hollow sub component
      this._bounceSynth_osc(
        ctx,
        now,
        "triangle",
        62 * pitchJitter,
        48 * pitchJitter,
        0.0,
        0.22,
        vol * 0.4,
        bounceGain,
      );
      // Bright contact attack (glass character)
      this._bounceSynth_noise(
        ctx,
        now,
        850 + intensity * 250,
        2.0,
        0.09,
        vol * 0.55,
        bounceGain,
      );
    } else if (surface === "window") {
      // Window (same character as the old rim sound — deep steel ring)
      const vol = strength * 0.15;
      const impactFreq = (55 + intensity * 25) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        impactFreq * 1.5,
        impactFreq,
        0.015,
        0.14,
        vol * 0.65,
        bounceGain,
      );
      const ringBase = (85 + intensity * 35 + Math.random() * 15) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        ringBase * 1.03,
        ringBase,
        0.03,
        0.7 + intensity * 0.35,
        vol * 0.9,
        bounceGain,
      );
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        ringBase * 2.73,
        ringBase * 2.71,
        0.02,
        0.4 + intensity * 0.2,
        vol * 0.45,
        bounceGain,
      );
      this._bounceSynth_noise(
        ctx,
        now,
        200 + intensity * 100,
        2.5,
        0.05,
        vol * 0.4,
        bounceGain,
      );
    } else {
      // Rim: rubber ball striking coated iron — sharp metallic clang with rubbery thud
      const vol = strength * 0.21;

      // Rubber thud: short, low — the ball's own body compressing against hard metal
      const thudFreq = (75 + intensity * 30) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        thudFreq * 1.6,
        thudFreq,
        0.008,
        0.09 + intensity * 0.04,
        vol * 0.7,
        bounceGain,
      );

      // Coated iron fundamental: thick steel tube bent into a ring resonates 70–100 Hz
      const ironBase = (72 + intensity * 22 + Math.random() * 10) * pitchJitter;
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        ironBase * 1.02,
        ironBase,
        0.01,
        0.45 + intensity * 0.3,
        vol * 0.95,
        bounceGain,
      );

      // Inharmonic second partial (coated tube bending mode ~2.4×, fades faster than fundamental)
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        ironBase * 2.42,
        ironBase * 2.4,
        0.008,
        0.22 + intensity * 0.12,
        vol * 0.5,
        bounceGain,
      );

      // Third partial (fades quickly — gives the initial metallic clang)
      this._bounceSynth_osc(
        ctx,
        now,
        "sine",
        ironBase * 3.85,
        ironBase * 3.83,
        0.005,
        0.07,
        vol * 0.28,
        bounceGain,
      );

      // Mid attack transient — clang of rubber on metal
      this._bounceSynth_noise(
        ctx,
        now,
        280 + intensity * 120,
        3.5,
        0.038,
        vol * 0.5,
        bounceGain,
      );

      // Low coating "thock" — coating deadens the impact slightly
      this._bounceSynth_noise(
        ctx,
        now,
        90 + intensity * 30,
        4.0,
        0.025,
        vol * 0.3,
        bounceGain,
      );
    }
  }

  private effectInput(
    position: Position,
    effect?: AcousticEffect,
    durationMs = 700,
  ) {
    const emitter = this.acoustics!.source(position, { effect });
    setTimeout(emitter.release, durationMs);
    return emitter.input;
  }

  public playWoodBreak(position: [number, number, number]) {
    if (!this.ctx || !this.analyserOut) return;
    if (this.rangeSounds?.play("splinter", position, { effect: "break" }))
      return;
    const ctx = this.ctx,
      now = ctx.currentTime;
    const destination = this.effectInput(position, "break");
    // A short hollow knock with several staggered fibre tears.
    this._bounceSynth_osc(
      ctx,
      now,
      "sine",
      270,
      90,
      0.095,
      0.26,
      0.14,
      destination,
    );
    for (const [delay, frequency] of [
      [0, 3100],
      [0.017, 1640],
      [0.041, 2300],
      [0.087, 810],
    ])
      this._bounceSynth_noise(
        ctx,
        now + delay,
        frequency,
        0.82,
        0.045,
        0.39,
        destination,
      );
  }

  public playTargetHit(position: Position, bullseye: boolean, local = true) {
    if (!this.ctx || !this.analyserOut) return;
    const effect = local ? "hit" : "collision";
    if (
      this.rangeSounds?.play("ceramic", position, {
        rate: bullseye ? 1.35 : 1,
        effect,
      })
    )
      return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const destination = this.effectInput(position, effect);
    // A crisp ceramic tap, then two short, slightly inharmonic resonances.
    const pitch = (bullseye ? 1760 : 1230) * (0.985 + Math.random() * 0.03);
    this._bounceSynth_noise(ctx, now, 3200, 0.9, 0.028, 0.25, destination);
    this._bounceSynth_osc(
      ctx,
      now,
      "sine",
      pitch * 1.02,
      pitch,
      0.012,
      0.19,
      0.19,
      destination,
    );
    this._bounceSynth_osc(
      ctx,
      now,
      "sine",
      pitch * 2.34,
      pitch * 2.31,
      0.01,
      0.075,
      0.08,
      destination,
    );
  }

  public playCeramicSound(position: [number, number, number]) {
    if (!this.ctx || !this.analyserOut) return;
    if (this.rangeSounds?.play("shatter", position, { effect: "break" }))
      return;
    const ctx = this.ctx,
      now = ctx.currentTime;
    const destination = this.effectInput(position, "break");
    this._bounceSynth_noise(ctx, now, 3700, 1.2, 0.068, 0.31, destination);
    for (const [delay, freq] of [
      [0, 2450],
      [0.026, 1710],
      [0.081, 3080],
      [0.119, 2330],
    ]) {
      this._bounceSynth_osc(
        ctx,
        now + delay,
        "sine",
        freq,
        freq * 0.96,
        0.046,
        0.18,
        0.11,
        destination,
      );
    }
  }

  public playImpact(position: Position, surface: ImpactSurface, local = true) {
    const effect = local ? "hit" : "collision";
    const clip = isStone(surface) ? "concrete" : surface;
    if (this.rangeSounds?.play(clip, position, { effect })) return;
    this.contactFallback(position, 1, 3400, effect);
  }

  public playBump(
    position: Position,
    clip: Bump,
    intensity: number,
    pitch: number,
  ) {
    if (
      this.rangeSounds?.play(clip, position, {
        rate: pitch,
        intensity,
        effect: "collision",
      })
    )
      return;
    this.contactFallback(position, intensity, 950, "collision");
  }

  private contactFallback(
    position: Position,
    intensity: number,
    hz: number,
    effect: AcousticEffect,
  ) {
    if (!this.ctx || !this.acoustics) return;
    const ctx = this.ctx,
      out = this.effectInput(position, effect);
    this._bounceSynth_noise(
      ctx,
      ctx.currentTime,
      hz,
      0.8,
      0.06,
      0.43 * intensity,
      out,
    );
    this._bounceSynth_osc(
      ctx,
      ctx.currentTime,
      "sine",
      210,
      82,
      0.06,
      0.095,
      0.25 * intensity,
      out,
    );
  }

  public playReload(position: [number, number, number], pistol: boolean) {
    this.rangeSounds?.play(pistol ? "slide" : "bolt", position);
  }

  public playCasing(position: Position, speed: number, pitch: number) {
    this.rangeSounds?.play("brass", position, {
      rate: pitch,
      intensity: Math.min(1, speed / 5),
    });
  }

  public playMenu() {
    if (this.dryGain) this.rangeSounds?.play("menu", this.dryGain);
  }

  public playBasket(position: Position) {
    this.rangeSounds?.play("basket", position);
  }

  public playHandling(position: Position, action: HandlingSound, strength = 1) {
    const sounds = this.rangeSounds;
    if (!sounds) return;
    switch (action) {
      case "pickup":
        sounds.play("soft", position, { intensity: 0.85 });
        break;
      case "throw":
        sounds.play("throw", position, {
          rate: 0.88 + 0.2 * strength,
          intensity: 0.5 + 0.5 * strength,
        });
        break;
      case "rackBall":
        sounds.play("padded", position);
        sounds.play("floor", position, { intensity: 0.55 });
        break;
      case "rackGun":
        sounds.play("clatter", position, { intensity: 0.85 });
        break;
    }
  }

  public playWeaponSound(
    position: [number, number, number],
    profile: "pistol" | "rifle" | "smg" | "explosion",
  ) {
    if (!this.ctx || !this.analyserOut) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (profile === "explosion") {
      // A Dragon can set off both drums on the same step. Stagger their
      // attacks without building a playback queue during a longer barrage.
      const delay = Math.min(0.138, Math.max(0, this.nextBlast - now));
      const intensity = delay ? 0.72 : 1;
      const crack = now + delay;
      this.nextBlast = crack + 0.069;
      if (
        this.rangeSounds?.play(profile, position, {
          effect: "explosion",
          rate: delay ? 0.95 : 1,
          intensity,
          delay,
        })
      )
        return;
      // Keep the two attacks distinct while the bank is loading.
      const out = this.effectInput(position, "explosion", 2100);
      const boom = crack + 0.076;
      this._bounceSynth_noise(
        ctx,
        crack,
        2800,
        0.7,
        0.14,
        1.45 * intensity,
        out,
      );
      this._bounceSynth_osc(
        ctx,
        boom,
        "triangle",
        136,
        46,
        0.16,
        1.7,
        0.65 * intensity,
        out,
      );
      this._bounceSynth_noise(ctx, boom, 240, 0.7, 1.6, 1.9 * intensity, out);
      return;
    }
    if (this.rangeSounds?.play(profile, position, { effect: "gunshot" })) {
      if (profile === "pistol")
        this.rangeSounds.play("slide", position, {
          rate: 0.85,
          intensity: 0.9,
          delay: 0.034,
        });
      return;
    }
    const destination = this.effectInput(position, "gunshot");
    const volume = weaponVolume[profile];
    this._bounceSynth_osc(
      ctx,
      now,
      "sawtooth",
      profile === "pistol" ? 180 : 130,
      25,
      0.12,
      0.12,
      volume,
      destination,
    );
    this._bounceSynth_noise(
      ctx,
      now,
      1600,
      1,
      0.055,
      volume * 0.65,
      destination,
    );
  }

  /** Oscillator with pitch-sweep envelope: startFreq → endFreq, then exponential volume decay */
  private _bounceSynth_osc(
    ctx: AudioContext,
    now: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    pitchSweepDur: number,
    decayDur: number,
    volume: number,
    destination: AudioNode,
  ) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    if (pitchSweepDur > 0) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(endFreq, 1),
        now + pitchSweepDur,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + decayDur);

    osc.connect(gain);
    gain.connect(destination);
    osc.start(now);
    osc.stop(now + decayDur + 0.05);
  }

  /** Short bandpass-filtered noise burst (rubber/material contact attack) */
  private _bounceSynth_noise(
    ctx: AudioContext,
    now: number,
    filterFreq: number,
    filterQ: number,
    decayDur: number,
    volume: number,
    destination: AudioNode,
  ) {
    const bufLen = Math.ceil(ctx.sampleRate * (decayDur + 0.02));
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterFreq;
    filter.Q.value = filterQ;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + decayDur);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    source.start(now);
    source.stop(now + decayDur + 0.02);
  }
}

// Export a singleton
export const audioManager = new AudioManager();
