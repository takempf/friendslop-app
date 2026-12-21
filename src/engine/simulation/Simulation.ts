import { World } from "miniplex";
import type { ISharedWorld } from "@/engine/networking/ISharedWorld";
import {
  compareSnapshots,
  validSnapshot,
  type OwnedSnapshot,
} from "@/gameplay/equipment/replication";
type Point = { x: number; y: number; z: number };
export interface Entity {
  readonly id: number;
  readonly generation: number;
  readonly kind: string;
  authority?: { ownerId: number; version: number; sequence: number };
  held: boolean;
  local: boolean;
  dynamic: boolean;
  previous: Point;
  position: Point;
  data?: Record<string, unknown>;
  respawn: boolean;
}
type System = (entity: Entity, room: ISharedWorld, tick: number) => void;
export type Module = { kind: string; step: System };
export class Simulation {
  private world = new World<Entity>();
  private live = new Map<number, Entity>();
  private generations = new Map<number, number>();
  private systems = new Map<string, (room: ISharedWorld) => void>();
  private deferred: (() => void)[] = [];
  private running = false;
  private tick = 0;
  install({ kind, step }: Module) {
    if (this.systems.has(kind)) throw Error("Duplicate module " + kind);
    const query = this.world.where((e) => e.kind === kind);
    const run = (room: ISharedWorld) => {
      for (const e of query)
        if (e.local && e.authority) step(e, room, this.tick);
    };
    this.systems.set(kind, run);
    return () => {
      if (this.systems.get(kind) === run) {
        this.systems.delete(kind);
        query.disconnect();
      }
    };
  }
  spawn(id: number, kind: string) {
    if (this.live.has(id)) throw Error("Duplicate entity " + id);
    const generation = this.generations.get(id) ?? 0;
    const e: Entity = {
      id,
      kind,
      generation,
      held: false,
      local: false,
      dynamic: false,
      respawn: false,
      previous: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: 0, z: 0 },
    };
    this.live.set(id, e);
    if (this.running) this.deferred.push(() => this.world.add(e));
    else this.world.add(e);
    return e;
  }
  get(id: number) {
    return this.live.get(id);
  }
  despawn(e: Entity) {
    if (this.live.get(e.id) !== e) return;
    this.live.delete(e.id);
    this.generations.set(e.id, e.generation + 1);
    if (this.running) this.deferred.push(() => this.world.remove(e));
    else this.world.remove(e);
  }
  accept(id: number, s: OwnedSnapshot, peer: number) {
    const e = this.live.get(id);
    if (
      !e ||
      !validSnapshot(s) ||
      !Number.isSafeInteger(s.ownerId) ||
      (s.generation ?? 0) !== e.generation
    )
      return false;
    const a = e.authority;
    if (
      a &&
      compareSnapshots(s, {
        ...s,
        ownerId: a.ownerId,
        ownerVersion: a.version,
        sequence: a.sequence,
      }) <= 0
    )
      return false;
    e.authority = {
      ownerId: s.ownerId,
      version: s.ownerVersion!,
      sequence: s.sequence!,
    };
    e.local = s.ownerId === peer;
    e.held = !!s.held;
    e.dynamic = !s.held;
    e.data = s.gameData;
    const [x, y, z] = s.pos;
    e.position = { x, y, z };
    e.previous = e.position;
    return true;
  }
  step(room: ISharedWorld) {
    this.tick++;
    this.running = true;
    try {
      for (const run of this.systems.values()) run(room);
    } finally {
      this.running = false;
      for (const change of this.deferred) change();
      this.deferred.length = 0;
    }
  }
  dispose() {
    for (const e of this.live.values()) this.despawn(e);
    this.systems.clear();
  }
}
