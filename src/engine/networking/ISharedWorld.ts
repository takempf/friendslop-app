import type { OwnedSnapshot } from "@/gameplay/equipment/replication";

export type SessionRecord = { [key: string]: unknown };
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
  subscribe(callback: () => void, scope?: string): () => void;
  emit(scope: string, cue: SessionRecord): void;
  listen(scope: string, callback: (cue: SessionRecord) => void): () => void;
  award(round: string, id: string, player: number, points: number): boolean;
  scores(): Map<number, number>;
}
