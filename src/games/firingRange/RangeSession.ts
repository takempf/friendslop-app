import type { ISharedWorld } from "@/sync/ISharedWorld";
import { TARGETS } from "@/constants/range";
import {
  breakPlate,
  fractureAge,
  type Fracture,
  PLATE_SCOPE,
  REPAIR_SECONDS,
  strikePlates,
} from "@/level/plates";
import { Vector3 } from "three";
import {
  activeTrial,
  createTrial,
  finishTrial,
  hitTarget,
  HITS_TO_BREAK,
  inFiringBay,
  isTrial,
  RANGE_SCOPE,
  recordShot,
  targetAt,
  type TargetHit,
  type Tier,
  type Trial,
} from "./trials";
import type { WeaponId } from "./weapons";

export const SHOT_SCOPE = "firing-range-shots:v1";
export class RangeSession {
  world: ISharedWorld | null = null;
  myId = -1;
  name = "Player";
  connected = new Set<number>();
  winner: Trial | undefined;
  notice = "Free practice · Break targets in one hit or select a timed trial.";
  resetWeapon = 0;
  lastHitUntil = 0;
  lastHitPoints = 0;
  lastHitBroke = false;
  private practice?: Map<number, Fracture>;
  recoverUntil = 0;
  effectSequence = 0;
  stepTime = 0;
  readonly playerPosition = new Vector3();
  private stop?: () => void;
  private cache?: Map<number, Trial>;
  private offsets = new Map<number, number>();
  private trials() {
    if (!this.cache) {
      this.offsets.clear();
      this.cache = this.world?.records<Trial>(RANGE_SCOPE) ?? new Map();
      for (const [id, t] of this.cache) {
        if (!isTrial(t) || t.owner !== id) {
          this.cache.delete(id);
          continue;
        }
        const shift = (this.world?.offsetMs(id) ?? 0) / 1000;
        if (id !== this.myId) this.offsets.set(id, shift);
        if (shift)
          this.cache.set(id, {
            ...t,
            start: t.start + shift,
            end: t.end + shift,
          });
      }
    }
    return this.cache;
  }
  // Only the owner scores. Keep replay protection local to its current trial.
  private readonly scored = new Set<string>();
  get mine(): Trial | undefined {
    return this.trials().get(this.myId);
  }
  attach(world: ISharedWorld | null, id: number, name: string) {
    if (this.world !== world || this.myId !== id) {
      this.stop?.();
      this.cache = undefined;
      this.practice = undefined;
      const stopTrials = world?.subscribe(() => {
        this.cache = undefined;
      }, RANGE_SCOPE);
      const stopPractice = world?.subscribe(() => {
        this.practice = undefined;
      }, PLATE_SCOPE);
      this.stop = () => {
        stopTrials?.();
        stopPractice?.();
      };
      this.winner = undefined;
      this.scored.clear();
      this.recoverUntil = 0;
    }
    this.world = world;
    this.myId = id;
    this.name = name;
  }
  setConnected(ids: Iterable<number>) {
    this.connected.clear();
    this.connected.add(this.myId);
    for (const id of ids) this.connected.add(id);
  }
  update(
    now: number,
    position: { x: number; y: number; z: number },
    heldWeapon: WeaponId | undefined,
    armed = false,
  ) {
    this.stepTime = now;
    this.playerPosition.copy(position);
    if (!this.world) return;
    // A late join may receive the document before the first clock exchange.
    for (const [id, offset] of this.offsets)
      if (Math.abs(this.world.offsetMs(id) / 1000 - offset) > 0.005) {
        this.cache = undefined;
        break;
      }
    const records = this.trials();
    this.winner = activeTrial(records.values(), now, this.connected);
    const mine = records.get(this.myId);
    if (!mine || mine.status !== "active") return;
    let result = mine;
    if (now >= mine.end) result = finishTrial(mine);
    else if (mine.destroyed === TARGETS.length) return;
    else if (!inFiringBay(position))
      result = finishTrial(mine, "Left the firing bay");
    // Dragon self-destruct deliberately leaves the hands empty until detonation.
    else if (
      (!heldWeapon && !armed && now >= this.recoverUntil) ||
      (heldWeapon && heldWeapon !== mine.weapon)
    )
      result = finishTrial(mine, "Dropped or changed weapon");
    else if (this.winner && this.winner.owner !== this.myId)
      result = finishTrial(mine, "Range reserved by another player");
    if (result !== mine) {
      this.save(result);
      if (!this.winner) this.world.reset(PLATE_SCOPE);
    }
  }
  save(trial: Trial) {
    this.world?.setRecord(RANGE_SCOPE, this.myId, trial);
    if (this.winner?.owner === this.myId)
      this.winner = trial.status === "active" ? trial : undefined;
  }
  start(
    weapon: WeaponId | undefined,
    tier: Tier,
    now = this.stepTime,
    position = this.playerPosition,
  ) {
    if (!weapon) {
      this.notice = "Pick up a gun first (E / X).";
      return;
    }
    if (!this.world || !inFiringBay(position)) return;
    const winner = activeTrial(this.trials().values(), now, this.connected);
    if (winner) {
      this.notice = `${winner.name} is using the range. Wait for the result.`;
      return;
    }
    const trial = createTrial(this.myId, this.name, weapon, tier, now);
    this.world.reset(PLATE_SCOPE);
    this.world.setRecord(RANGE_SCOPE, this.myId, trial);
    this.winner = trial;
    this.scored.clear();
    this.lastHitUntil = 0;
    this.resetWeapon++;
    this.recoverUntil = 0;
    this.notice = "Trial begins in 3 seconds. Face downrange.";
  }
  canScore(now: number) {
    return (
      this.winner?.owner === this.myId &&
      this.winner.status === "active" &&
      this.winner.destroyed < TARGETS.length &&
      now >= this.winner.start &&
      now < this.winner.end
    );
  }
  /** Every consumer, including aim assist and proximity charges, sees the same faces. */
  target(index: number, now: number) {
    const target = targetAt(index, this.winner, now);
    if (!this.winner && this.world) {
      this.practice ??= this.world.records<Fracture>(PLATE_SCOPE);
      const fracture = this.practice.get(TARGETS[index].plateId);
      if (fractureAge(this.world, fracture, now) < REPAIR_SECONDS) {
        target.visible = false;
        target.damage = HITS_TO_BREAK;
      }
    }
    return target;
  }
  shoot(
    origin: Vector3,
    direction: Vector3,
    limit: number,
    now: number,
    weapon: WeaponId,
    shotId: string = `${weapon}:${now}`,
  ): TargetHit | null {
    const scoring = this.canScore(now) && this.winner?.weapon === weapon;
    if (scoring && this.scored.has(shotId)) return null;
    const hits = TARGETS.map((_, i) =>
      hitTarget(origin, direction, this.target(i, now), limit),
    )
      .filter((h): h is TargetHit => h !== null)
      .sort((a, b) => a.distance - b.distance);
    const hit = hits[0] ?? null;
    if (hit) {
      this.lastHitUntil = now + 0.2;
      this.lastHitPoints = scoring ? hit.points : 0;
      this.lastHitBroke =
        !this.winner ||
        (scoring && this.winner.damage[hit.index] === HITS_TO_BREAK - 1);
      if (!this.winner && this.world)
        breakPlate(this.world, TARGETS[hit.index].plateId, this.myId, now);
    }
    if (scoring && this.winner) {
      this.scored.add(shotId);
      this.save(recordShot(this.winner, hit ? [hit] : [], now));
    }
    return hit;
  }
  launchMine(token: string, now: number) {
    if (
      !this.canScore(now) ||
      this.winner?.weapon !== "dragon" ||
      this.scored.has(token) ||
      this.winner.pendingMines.includes(token)
    )
      return;
    this.scored.add(token);
    const trial = recordShot(this.winner, [], now);
    this.save({ ...trial, pendingMines: [...trial.pendingMines, token] });
  }
  explode(
    position: Vector3,
    now: number,
    trialId: string | undefined,
    token?: string,
  ) {
    if (
      this.canScore(now) &&
      this.winner &&
      this.winner.id === trialId &&
      token
    ) {
      // Consuming the token also suppresses duplicate explosions and effects.
      if (!this.winner.pendingMines.includes(token)) return;
      const hits = TARGETS.map((_, i) => this.target(i, now))
        .filter((t) => t.visible && t.point.distanceTo(position) <= 4)
        .map((t) => ({
          index: t.index,
          points: 10,
          distance: t.point.distanceTo(position),
          point: t.point,
        }));
      const trial = {
        ...this.winner,
        damage: [...this.winner.damage],
        pendingMines: this.winner.pendingMines.filter((id) => id !== token),
      };
      for (const hit of hits) trial.damage[hit.index] = HITS_TO_BREAK - 1;
      this.save(recordShot(trial, hits, now, false));
      this.recoverUntil = now + 10;
    } else if (!trialId && !this.winner && this.world) {
      for (const [i, { plateId }] of TARGETS.entries()) {
        const target = this.target(i, now);
        if (target.visible && target.point.distanceToSquared(position) <= 16)
          breakPlate(this.world, plateId, this.myId, now);
      }
    }
    this.effect(position, position, "dragon", now, true);
  }
  effect(
    from: Vector3,
    to: Vector3,
    weapon: WeaponId,
    now: number,
    explosion = false,
  ) {
    strikePlates(this.world, this.myId, to, now, explosion ? 4 : 0);
    this.world?.emit(SHOT_SCOPE, {
      id: `${this.myId}:${++this.effectSequence}:${now}`,
      from: from.toArray(),
      to: to.toArray(),
      weapon,
      time: now,
      explosion,
    });
  }
}
