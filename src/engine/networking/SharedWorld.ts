import { PeerClock } from "./motion";
import * as Y from "yjs";
import {
  compareSnapshots,
  validSnapshot,
  type OwnedSnapshot,
} from "@/gameplay/equipment/replication";

import type { CueListener, ISharedWorld, SessionRecord } from "./ISharedWorld";

/** Durable checkpoints and game-scoped records. Awareness carries live motion;
 * this document carries sleeping objects, late-join state and trial results. */
export class SharedWorld implements ISharedWorld {
  readonly clock = new PeerClock();
  offsetMs(id: number) {
    return this.clock.offset(id);
  }
  private checkpoints: Y.Map<OwnedSnapshot>;
  private sessions: Y.Map<SessionRecord>;
  private epochs: Y.Map<string>;
  private awards: Y.Map<{ player: number; points: number }>;
  private listeners = new Map<string, Set<CueListener>>();
  private send?: (scope: string, cue: SessionRecord) => void;
  constructor(
    privateDoc: Y.Doc,
    send?: (scope: string, cue: SessionRecord) => void,
  ) {
    this.send = send;
    this.awards = privateDoc.getMap("world:awards:v1");
    this.checkpoints = privateDoc.getMap("world:checkpoints:v2");
    this.sessions = privateDoc.getMap("world:sessions:v2");
    this.epochs = privateDoc.getMap("world:epochs:v2");
  }
  checkpoint(id: number, snapshot: OwnedSnapshot): void {
    if (!validSnapshot(snapshot) || !Number.isSafeInteger(snapshot.ownerId))
      return;
    const old = this.checkpoints.get(`${id}:${snapshot.ownerId}`);
    if (old && compareSnapshots(old, snapshot) >= 0) return;
    // Separate writer keys avoid Y.Map last-writer conflicts between owners.
    this.checkpoints.set(`${id}:${snapshot.ownerId}`, snapshot);
  }
  getEntities(): Map<number, OwnedSnapshot> {
    const entities = new Map<number, OwnedSnapshot>();
    this.checkpoints.forEach((snapshot, key) => {
      if (!validSnapshot(snapshot) || !Number.isSafeInteger(snapshot.ownerId))
        return;
      const id = Number(key.split(":")[0]);
      const old = entities.get(id);
      if (!old || compareSnapshots(snapshot, old) > 0)
        entities.set(id, snapshot);
    });
    return entities;
  }
  subscribeEntities(callback: () => void): () => void {
    this.checkpoints.observe(callback);
    return () => this.checkpoints.unobserve(callback);
  }
  epoch(scope: string): string {
    return this.epochs.get(scope) ?? "initial";
  }
  reset(scope: string): void {
    this.epochs.doc!.transact(() => {
      const prefix = scope + ":" + this.epoch(scope) + ":";
      for (const key of this.sessions.keys())
        if (key.startsWith(prefix)) this.sessions.delete(key);
      if (scope === "scores") this.awards.clear();
      this.epochs.set(scope, crypto.randomUUID());
    });
  }
  setRecord(scope: string, player: number, record: SessionRecord): void {
    this.sessions.set(`${scope}:${this.epoch(scope)}:${player}`, record);
  }
  records<T extends SessionRecord>(scope: string): Map<number, T> {
    const prefix = `${scope}:${this.epoch(scope)}:`;
    const result = new Map<number, T>();
    this.sessions.forEach((record, key) => {
      if (key.startsWith(prefix))
        result.set(Number(key.slice(prefix.length)), record as T);
    });
    return result;
  }
  subscribe(callback: (local: boolean) => void, scope?: string): () => void {
    const records = (event: Y.YMapEvent<SessionRecord>) => {
      if (
        !scope ||
        Array.from(event.keysChanged).some((k) =>
          k.startsWith(scope + ":" + this.epoch(scope) + ":"),
        )
      )
        callback(event.transaction.local);
    };
    const epoch = (event: Y.YMapEvent<string>) => {
      if (!scope || event.keysChanged.has(scope))
        callback(event.transaction.local);
    };
    this.sessions.observe(records);
    this.epochs.observe(epoch);
    const awards = (_: unknown, transaction: Y.Transaction) =>
      callback(transaction.local);
    if (scope === "scores") this.awards.observe(awards);
    return () => {
      this.sessions.unobserve(records);
      this.epochs.unobserve(epoch);
      if (scope === "scores") this.awards.unobserve(awards);
    };
  }
  listen(scope: string, callback: CueListener) {
    const set = this.listeners.get(scope) ?? new Set();
    this.listeners.set(scope, set);
    set.add(callback);
    return () => {
      set.delete(callback);
      if (!set.size) this.listeners.delete(scope);
    };
  }
  receive(scope: string, cue: SessionRecord, sender?: number) {
    // Translate once using the transport identity, never the claimed owner.
    const event =
      sender !== undefined && typeof cue.time === "number"
        ? { ...cue, time: cue.time + this.offsetMs(sender) / 1000 }
        : cue;
    this.listeners.get(scope)?.forEach((cb) => {
      if (sender === undefined) cb(event, false);
      else cb(event, false, sender);
    });
  }
  emit(scope: string, cue: SessionRecord) {
    this.listeners.get(scope)?.forEach((cb) => cb(cue, true));
    this.send?.(scope, cue);
  }
  award(round: string, id: string, player: number, points: number) {
    if (
      round !== this.epoch("scores") ||
      !id ||
      id.length > 128 ||
      !Number.isSafeInteger(player) ||
      ![2, 3].includes(points)
    )
      return false;
    const key = round + ":" + id;
    if (this.awards.has(key)) return false;
    this.awards.set(key, { player, points });
    return true;
  }
  scores() {
    const prefix = this.epoch("scores") + ":";
    const totals = new Map<number, number>();
    this.awards.forEach((award, key) => {
      if (
        !key.startsWith(prefix) ||
        !Number.isSafeInteger(award?.player) ||
        ![2, 3].includes(award.points)
      )
        return;
      totals.set(award.player, (totals.get(award.player) ?? 0) + award.points);
    });
    return totals;
  }
}
