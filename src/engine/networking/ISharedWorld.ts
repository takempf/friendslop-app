import type { OwnedSnapshot } from "@/gameplay/equipment/replication";

export type SessionRecord = { [key: string]: unknown };
/** Cue timestamps are in the recipient's epoch. Only emit() delivers locally.
 * The transport supplies the remote sender independently of the payload. */
export type CueListener = (
  cue: SessionRecord,
  local: boolean,
  sender?: number,
) => void;
/** Transport-independent durable state contract for game modules. */
export interface ISharedWorld {
  offsetMs(id: number): number;
  checkpoint(id: number, snapshot: OwnedSnapshot): void;
  getEntities(): Map<number, OwnedSnapshot>;
  subscribeEntities(callback: () => void): () => void;
  epoch(scope: string): string;
  reset(scope: string): void;
  setRecord(scope: string, player: number, record: SessionRecord): void;
  records<T extends SessionRecord>(scope: string): Map<number, T>;
  subscribe(callback: (local: boolean) => void, scope?: string): () => void;
  emit(scope: string, cue: SessionRecord): void;
  listen(scope: string, callback: CueListener): () => void;
  award(round: string, id: string, player: number, points: number): boolean;
  scores(): Map<number, number>;
}
