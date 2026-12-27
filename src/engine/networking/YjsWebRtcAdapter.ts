import type { VoicePeer } from "./voiceStats";
import { metrics } from "@/gameplay/metrics";
import { networkTime, ownerAge } from "./motion";
import type { SessionRecord } from "./ISharedWorld";
import { SharedWorld } from "./SharedWorld";
import * as Y from "yjs";
import { WebrtcProvider } from "y-webrtc";
import type {
  IGameSync,
  PlayerState,
  ChatMessage,
  EntitySnapshot,
  SoundEvent,
} from "./IGameSync";
import { COLOR_POOL, EMOJI_POOL } from "@/utils/colors";

type Cue = { scope: string; record: SessionRecord; at: number };
const validVector = (v: unknown) =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
export class YjsWebRtcAdapter implements IGameSync {
  private doc: Y.Doc;
  public readonly world: SharedWorld;
  private provider: WebrtcProvider | null = null;
  private chatArray: Y.Array<ChatMessage>;
  private cues: Cue[] = [];
  private seen = new Map<number, Set<string>>();
  get pendingCues() {
    return this.cues.length > 0;
  }
  private enqueue(scope: string, record: SessionRecord) {
    if (this.cues.length >= 16) this.cues.shift();
    this.cues.push({ scope, record, at: networkTime() });
  }

  public onLocalAppearance: (colorIndex: number, emojiIndex: number) => void =
    () => {};
  public onPlayerJoin: (clientId: number, state: PlayerState) => void =
    () => {};
  public onPlayerLeave: (clientId: number) => void = () => {};
  public onPlayerUpdate: (clientId: number, state: PlayerState) => void =
    () => {};
  public onPlayerMove: (
    clientId: number,
    position: [number, number, number],
    rotation: [number, number, number],
    sampleMs: number,
  ) => void = () => {};

  private chatListeners: Set<(messages: ChatMessage[]) => void> = new Set();

  // Track known players to detect joins and leaves reliably
  private knownPlayers: Set<number> = new Set();
  // Track last-seen appearance per player to detect changes
  private knownAppearances = new Map<
    number,
    { colorIndex?: number; emojiIndex?: number }
  >();
  private name: string = "Player_" + Math.floor(Math.random() * 1000);

  private _colorIndex: number = 0;
  private _emojiIndex: number = 0;
  private _colorAssigned: boolean = false;
  private localStream: MediaStream | null = null;

  constructor() {
    this.doc = new Y.Doc();
    this.world = new SharedWorld(this.doc, (scope, cue) =>
      this.enqueue(scope, cue),
    );
    this.chatArray = this.doc.getArray<ChatMessage>("chat");

    this.chatArray.observe(() => {
      const messages = this.chatArray.toArray();
      this.chatListeners.forEach((cb) => cb(messages));
    });

    let round = this.world.epoch("scores");
    this.world.subscribe(() => {
      if (round !== this.world.epoch("scores")) {
        round = this.world.epoch("scores");
        this.onResetScores();
      }
      this.onScoreUpdated(this.world.scores());
    }, "scores");
  }

  public onEntityStatesReceived: (
    ownerId: number,
    states: Record<number, EntitySnapshot>,
  ) => void = () => {};

  public onResetScores: () => void = () => {};

  public onScoreUpdated: (scores: Map<number, number>) => void = () => {};

  public onSoundEvent: (event: SoundEvent) => void = () => {};
  public broadcastSoundEvent(event: SoundEvent) {
    this.enqueue("sound", { ...event });
  }
  public broadcastReset() {
    this.world.reset("scores");
  }
  public onPlayerStream: (clientId: number, stream: MediaStream) => void =
    () => {};
  public onPlayerStreamRemove: (clientId: number) => void = () => {};

  public get myId(): number {
    return this.doc.clientID;
  }

  public get myName(): string {
    return this.name;
  }

  public get myColorIndex(): number {
    return this._colorIndex;
  }

  public get myEmojiIndex(): number {
    return this._emojiIndex;
  }

  public async connect(
    roomName: string,
    localStream?: MediaStream,
  ): Promise<void> {
    if (this.provider) return;
    if (localStream) {
      this.localStream = localStream;
    }
    const signalingHost = import.meta.env.VITE_SIGNALING_HOST;
    if (!import.meta.env.DEV && !signalingHost) {
      // `vite preview` proxies this origin; a hosted build has nothing there.
      console.warn(
        "VITE_SIGNALING_HOST was not set at build time, so signaling uses this page's host. Hosted builds cannot reach other players.",
      );
    }
    const host =
      import.meta.env.DEV || !signalingHost
        ? window.location.host
        : signalingHost;
    const signalingServerUrl = `wss://${host}/signaling/${encodeURIComponent(roomName)}`;

    this.provider = new WebrtcProvider(`${roomName}:world-v12`, this.doc, {
      signaling: [signalingServerUrl],
      peerOpts: this.localStream ? { stream: this.localStream } : {},
    });

    const provider = this.provider;
    provider.on("peers", ({ added, removed }) => {
      if (this.provider !== provider) return;
      for (const id of removed) {
        this.remoteStreams.delete(id);
        const clientId = this.webrtcToClientId.get(id);
        if (clientId !== undefined) this.onPlayerStreamRemove(clientId);
      }
      for (const id of added) {
        const conn = provider.room?.webrtcConns.get(id);
        if (!conn) continue; // BroadcastChannel peers have no media connection.

        // simple-peer.streams holds OUR outbound microphone. Only the stream
        // event carries the remote stream, after its tracks have been added.
        conn.peer.on("stream", (stream: MediaStream) => {
          if (
            this.provider !== provider ||
            provider.room?.webrtcConns.get(id) !== conn ||
            stream === this.localStream ||
            !stream.getAudioTracks().length ||
            this.remoteStreams.get(id) === stream
          )
            return;
          // Awareness can expire and return while the media link stays live.
          this.remoteStreams.set(id, stream);
          const clientId = this.webrtcToClientId.get(id);
          if (clientId !== undefined) this.onPlayerStream(clientId, stream);
        });
      }
    });

    const awareness = this.provider.awareness;

    // Helper: collect used color/emoji indices from other peers
    const getUsedIndices = () => {
      const states = awareness.getStates();
      const usedColors = new Set<number>();
      const usedEmojis = new Set<number>();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      states.forEach((state: any, clientId: number) => {
        if (clientId === this.doc.clientID) return;
        const ps = state?.playerState as PlayerState | undefined;
        if (ps?.colorIndex !== undefined) usedColors.add(ps.colorIndex);
        if (ps?.emojiIndex !== undefined) usedEmojis.add(ps.emojiIndex);
      });
      return { usedColors, usedEmojis };
    };

    // Helper: pick a random index from a pool that isn't in the used set
    const pickRandomUnused = (poolSize: number, used: Set<number>): number => {
      const available = [];
      for (let i = 0; i < poolSize; i++) {
        if (!used.has(i)) available.push(i);
      }
      if (available.length === 0) {
        // All taken – pick a truly random one
        return Math.floor(Math.random() * poolSize);
      }
      return available[Math.floor(Math.random() * available.length)];
    };

    // Helper: assign unique color/emoji and broadcast via awareness
    const assignAppearance = () => {
      const peerId = provider.room?.peerId;

      const { usedColors, usedEmojis } = getUsedIndices();
      this._colorIndex = pickRandomUnused(COLOR_POOL.length, usedColors);
      this._emojiIndex = pickRandomUnused(EMOJI_POOL.length, usedEmojis);
      this._colorAssigned = true;
      this.onLocalAppearance(this._colorIndex, this._emojiIndex);

      awareness.setLocalStateField("playerState", {
        name: this.name,
        webrtcId: peerId,
        colorIndex: this._colorIndex,
        emojiIndex: this._emojiIndex,
      });
    };

    // Set initial presence after a short delay for awareness to sync
    setTimeout(() => {
      if (this.provider?.awareness === awareness) assignAppearance();
    }, 150);

    awareness.on(
      "change",
      (changes: { added: number[]; updated: number[]; removed: number[] }) => {
        const states = awareness.getStates();
        const received = networkTime();
        let appearanceChanged = false;
        [...changes.added, ...changes.updated].forEach((clientId) => {
          if (clientId === this.doc.clientID) return;
          const state = states.get(clientId);

          const playerState = state?.playerState as PlayerState;
          if (
            !playerState ||
            typeof playerState.name !== "string" ||
            !Number.isSafeInteger(clientId)
          )
            return;

          const peerId = playerState.webrtcId;
          if (peerId && !this.webrtcToClientId.has(peerId)) {
            this.webrtcToClientId.set(peerId, clientId);
            const stream = this.remoteStreams.get(peerId);
            if (stream) this.onPlayerStream(clientId, stream);
          }

          if (!this.knownPlayers.has(clientId)) {
            appearanceChanged = true;
            this.knownPlayers.add(clientId);
            this.knownAppearances.set(clientId, {
              colorIndex: playerState.colorIndex,
              emojiIndex: playerState.emojiIndex,
            });

            this.onPlayerJoin(clientId, {
              name: playerState.name.slice(0, 64),
              colorIndex: playerState.colorIndex,
              emojiIndex: playerState.emojiIndex,
              webrtcId: playerState.webrtcId,
            });
          } else {
            // Detect appearance changes and notify
            const known = this.knownAppearances.get(clientId);
            if (
              known?.colorIndex !== playerState.colorIndex ||
              known?.emojiIndex !== playerState.emojiIndex
            ) {
              this.knownAppearances.set(clientId, {
                colorIndex: playerState.colorIndex,
                emojiIndex: playerState.emojiIndex,
              });
              appearanceChanged = true;
              this.onPlayerUpdate(clientId, playerState);
            }
          }

          const packet = playerState as PlayerState & {
            sent?: number;
            echoes?: Record<number, [number, number]>;
            cues?: Cue[];
          };
          const sent = packet.sent;
          const echo = packet.echoes?.[this.myId];
          if (
            !sent ||
            !this.world.clock.observe(
              clientId,
              sent,
              received,
              Array.isArray(echo) && echo.every(Number.isFinite)
                ? echo
                : undefined,
            )
          )
            return;
          const offset = this.world.offsetMs(clientId);
          if (metrics.enabled)
            metrics.age.add(Math.max(0, received - sent - offset));
          if (
            packet.position &&
            packet.rotation &&
            validVector(packet.position) &&
            validVector(packet.rotation)
          ) {
            this.onPlayerMove(
              clientId,
              packet.position,
              packet.rotation,
              sent + offset,
            );
          }
          if (packet.entityStates)
            this.onEntityStatesReceived(clientId, packet.entityStates);
          // Awareness includes the last payload on join. Never replay its cues.
          if (!changes.added.includes(clientId) && Array.isArray(packet.cues))
            for (const cue of packet.cues.slice(-16)) {
              if (
                !cue?.record ||
                !Number.isFinite(cue.at) ||
                ownerAge(received / 1000, cue.at / 1000, offset) > 0.45
              )
                continue;
              if (
                typeof cue.scope !== "string" ||
                !["number", "string"].includes(typeof cue.record.id)
              )
                continue;
              const key = cue.scope + ":" + cue.record.id;
              const seen = this.seen.get(clientId) ?? new Set<string>();
              if (seen.has(key)) continue;
              seen.add(key);
              if (seen.size > 64) seen.delete(seen.values().next().value!);
              this.seen.set(clientId, seen);
              if (cue.scope === "sound") {
                const sound = cue.record as unknown as SoundEvent;
                if (
                  validVector(sound.pos) &&
                  Number.isFinite(sound.speed) &&
                  ["rim", "floor", "wall", "backboard", "window"].includes(
                    sound.surface,
                  )
                )
                  this.onSoundEvent(sound);
              } else this.world.receive(cue.scope, cue.record, clientId);
            }
        });

        // Conflict resolution: if a peer with a lower clientId has our color or emoji,
        // we defer to them and re-assign. Lower clientId always wins.
        if (appearanceChanged && this._colorAssigned) {
          let hasConflict = false;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          states.forEach((state: any, clientId: number) => {
            if (clientId === this.doc.clientID) return;
            if (clientId > this.doc.clientID) return; // They defer to us
            const ps = state?.playerState as PlayerState | undefined;
            if (
              ps?.colorIndex === this._colorIndex ||
              ps?.emojiIndex === this._emojiIndex
            ) {
              hasConflict = true;
            }
          });
          if (hasConflict) {
            assignAppearance();
          }
        }

        // Handle leaves
        changes.removed.forEach((clientId: number) => {
          if (this.knownPlayers.has(clientId)) {
            this.knownPlayers.delete(clientId);
            this.world.clock.remove(clientId);
            this.seen.delete(clientId);
            this.knownAppearances.delete(clientId);
            this.onPlayerLeave(clientId);

            for (const [
              webrtcId,
              mappedClientId,
            ] of this.webrtcToClientId.entries()) {
              if (mappedClientId === clientId) {
                this.webrtcToClientId.delete(webrtcId);
              }
            }
          }
        });
      },
    );
  }

  private webrtcToClientId = new Map<string, number>();
  private remoteStreams = new Map<string, MediaStream>();

  public setLocalStream(stream: MediaStream): void {
    if (this.localStream === stream) return;
    this.localStream = stream;
    if (!this.provider) return;
    this.provider.peerOpts = { ...this.provider.peerOpts, stream };
    this.provider.room?.webrtcConns.forEach((conn) => {
      if (conn.closed) return;
      try {
        conn.peer.addStream(stream);
      } catch (err) {
        console.warn("[WebRTC] Error adding stream to existing peer:", err);
      }
    });
  }

  public disconnect(): void {
    if (this.provider) {
      this.provider.destroy();
      this.provider = null;
    }
    this.localStream = null;
    this._colorAssigned = false;
    this.cues.length = 0;
    for (const id of this.knownPlayers) {
      this.world.clock.remove(id);
      this.onPlayerStreamRemove(id);
    }
    this.seen.clear();
    this.remoteStreams.clear();
    this.webrtcToClientId.clear();
    this.knownPlayers.clear();
    this.knownAppearances.clear();
  }

  public sendChatMessage(msg: string): void {
    if (!msg.trim()) return;

    const message: ChatMessage = {
      id: Math.random().toString(36).substring(7),
      senderId: this.doc.clientID,
      senderName: this.name,
      senderColorIndex: this._colorIndex,
      senderEmojiIndex: this._emojiIndex,
      text: msg,
      // eslint-disable-next-line no-restricted-syntax -- Chat displays the sender’s wall time.
      timestamp: Date.now(),
    };

    this.doc.transact(() => {
      this.chatArray.push([message]);
      if (this.chatArray.length > 100)
        this.chatArray.delete(0, this.chatArray.length - 100);
    });
  }

  public subscribeToChat(
    callback: (messages: ChatMessage[]) => void,
  ): () => void {
    this.chatListeners.add(callback);
    // Give initial state
    callback(this.chatArray.toArray());

    return () => {
      this.chatListeners.delete(callback);
    };
  }

  public updateMyPresence(state: PlayerState): void {
    if (!this.provider || !this._colorAssigned) return;

    const awareness = this.provider.awareness;
    const currentState = awareness.getLocalState()?.playerState || {};

    const payload = {
      ...currentState,
      ...state,
      sent: networkTime(),
      echoes: this.world.clock.echoes(),
      cues: this.cues.splice(0),
      name: this.name, // ensure name is preserved
      colorIndex: this._colorIndex,
      emojiIndex: this._emojiIndex,
    };
    if (metrics.enabled)
      metrics.bytes += new TextEncoder().encode(JSON.stringify(payload)).length;
    awareness.setLocalStateField("playerState", payload);
  }

  public getVoicePeers() {
    const peers = new Map<number, VoicePeer>();
    this.provider?.room?.webrtcConns.forEach((conn, peerId) => {
      const id = this.webrtcToClientId.get(peerId);
      if (id !== undefined && !conn.closed) peers.set(id, conn.peer);
    });
    return peers;
  }
}
