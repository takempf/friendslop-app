import { RangeSounds } from "./RangeSounds";
import {
  RoomAcoustics,
  type AcousticWorld,
  type Position,
} from "./RoomAcoustics";

import { SoundEffects } from "./SoundEffects";
/**
 * Convert a linear slider value to a perceptual gain using a quadratic curve.
 * Each equal slider distance maps to roughly equal perceived loudness change.
 * @param sliderValue  0–100 for master, 0–200 for per-peer
 * @returns gain multiplier (0 at 0, 1.0 at 100, 4.0 at 200)
 */
function perceptualGain(sliderValue: number): number {
  return Math.pow(sliderValue / 100, 2);
}

class AudioManager extends SoundEffects {
  private analyserMic: AnalyserNode | null = null;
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
}

// Export a singleton
export const audioManager = new AudioManager();
