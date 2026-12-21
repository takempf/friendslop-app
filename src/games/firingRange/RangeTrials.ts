import type { ISharedWorld } from "@/engine/networking/ISharedWorld";
import { LANES, LANE_TARGETS, TARGETS } from "@/constants/range";
import {
  fractureAge,
  type Contact as PlateContact,
  type Fracture,
  PLATE_SCOPE,
  REPAIR_SECONDS,
} from "@/world/summit/plates";
import { Vector3 } from "three";
import {
  activeTrial,
  BULLSEYE_DAMAGE,
  createTrial,
  damageAfterHit,
  finishTrial,
  hitTarget,
  TARGET_HP,
  holesAfterHit,
  inFiringBay,
  isTrial,
  RANGE_SCOPE,
  recordShot,
  targetAt,
  type TargetHit,
  type Trial,
  validHoles,
} from "./trials/trials";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { type WeaponId } from "@/gameplay/equipment/weapons";
import { type Bullet } from "./ballistics/ballistics";

export type PracticeHit = Fracture & { damage: number; holes?: PlateContact[] };

export class RangeTrials {
  readonly now: () => number;
  constructor(now = () => Date.now() / 1000) {
    this.now = now;
  }
  world: ISharedWorld | null = null;
  myId = -1;
  name = "Player";
  connected = new Set<number>();
  readonly lanes = LANES.map((): Trial | undefined => undefined);
  // The local shooter's reservation. Other lanes are still visible to them.
  run: Trial | undefined;
  // A brief reply to a trial button. The HUD drops it once it expires.
  notice = "";
  noticeUntil = 0;
  resetWeapon = 0;
  lastHitUntil = 0;
  lastHitPoints = 0;
  lastHitBroke = false;
  private practice?: Map<number, PracticeHit>;
  recoverUntil = 0;
  effectSequence = 0;
  protected readonly bullets: Bullet[] = [];
  stepTime = 0;
  readonly playerPosition = new Vector3();
  readonly playerVelocity = new Vector3();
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
  protected readonly scored = new Set<string>();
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
      this.lanes.fill(undefined);
      this.run = undefined;
      this.noticeUntil = this.lastHitUntil = 0;
      this.bullets.length = 0;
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
    // Aim and ejected cases follow travel after collisions. Treat a gap or
    // a move over twice sprint speed as a respawn or camera cut.
    const dt = now - this.stepTime;
    this.playerVelocity
      .subVectors(position, this.playerPosition)
      .divideScalar(PHYSICS_STEP);
    if (
      !this.stepTime ||
      Math.abs(dt - PHYSICS_STEP) >= 1e-5 ||
      this.playerVelocity.lengthSq() > 16 ** 2
    )
      this.playerVelocity.setScalar(0);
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
    this.run = undefined;
    for (let lane = 0; lane < LANES.length; lane++) {
      const trial = activeTrial(records.values(), now, this.connected, lane);
      this.lanes[lane] = trial;
      if (trial?.owner === this.myId) this.run = trial;
    }
    const mine = records.get(this.myId);
    if (!mine || mine.status !== "active") return;
    let result = mine;
    if (now >= mine.end) result = finishTrial(mine);
    else if (!inFiringBay(position))
      result = finishTrial(mine, "Left the firing bay");
    // Dragon self-destruct deliberately leaves the hands empty until detonation.
    else if (
      (!heldWeapon && !armed && now >= this.recoverUntil) ||
      (heldWeapon && heldWeapon !== mine.weapon)
    )
      result = finishTrial(mine, "Dropped or changed weapon");
    else if (!this.run)
      result = finishTrial(mine, "Lane taken by another player");
    if (result !== mine) this.save(result);
  }
  protected save(trial: Trial) {
    this.world?.setRecord(RANGE_SCOPE, this.myId, trial);
    if (this.run?.id === trial.id) {
      this.run =
        trial.status === "active" || trial.status === "passed"
          ? trial
          : undefined;
      this.lanes[trial.lane] = this.run;
    }
  }
  start(
    weapon: WeaponId | undefined,
    lane: number,
    now = this.stepTime,
    position = this.playerPosition,
  ) {
    if (!weapon) {
      this.say("Pick up a gun first.", now);
      return;
    }
    if (!this.world || !inFiringBay(position) || !LANE_TARGETS[lane]) return;
    const mine = this.mine;
    const occupant = activeTrial(
      this.trials().values(),
      now,
      this.connected,
      lane,
    );
    if (occupant && occupant.owner !== this.myId) {
      this.say(`${occupant.name} is using lane ${lane + 1}.`, now);
      return;
    }
    if (mine?.status === "active" && mine.end > now && mine.lane !== lane) {
      this.say(`Finish lane ${mine.lane + 1} first.`, now);
      return;
    }
    if (this.run) this.lanes[this.run.lane] = undefined;
    const trial = createTrial(
      this.myId,
      this.name,
      weapon,
      lane,
      now,
      mine?.bests,
    );
    // Refresh just these faces. A global reset would undo friends' practice hits.
    for (const index of LANE_TARGETS[lane]) {
      this.world.setRecord(PLATE_SCOPE, TARGETS[index].plateId, {
        owner: this.myId,
        time: now,
        damage: 0,
      } satisfies PracticeHit);
    }
    this.run = trial;
    this.save(trial);
    this.scored.clear();
    this.lastHitUntil = this.noticeUntil = 0;
    this.restock();
    this.recoverUntil = 0;
  }
  private say(notice: string, now: number) {
    this.notice = notice;
    this.noticeUntil = now + 4;
  }
  restock() {
    this.resetWeapon++;
  }
  canScore(now: number) {
    return (
      this.run?.status === "active" &&
      now >= this.run.start &&
      now < this.run.end
    );
  }
  canAimAt(index: number) {
    return this.lanes[TARGETS[index].lane] === this.run;
  }
  /** Every consumer, including aim assist and proximity charges, sees the same faces. */
  target(index: number, now: number) {
    const trial = this.lanes[TARGETS[index].lane];
    const target = targetAt(index, trial, now);
    if (!trial && this.world) {
      this.practice ??= this.world.records<PracticeHit>(PLATE_SCOPE);
      const hit = this.practice.get(TARGETS[index].plateId);
      if (!hit) return target;
      const age = fractureAge(this.world, hit, now);
      // Partial damage lasts until the face breaks. Only then start the
      // shared repair clock, including for older break-only records.
      if (hit.damage === undefined || hit.damage === TARGET_HP) {
        if (age >= REPAIR_SECONDS) return target;
        target.visible = false;
        target.damage = TARGET_HP;
      } else if (
        Number.isFinite(age) &&
        Number.isInteger(hit.damage) &&
        hit.damage > 0 &&
        hit.damage < TARGET_HP &&
        validHoles(hit.holes)
      ) {
        target.damage = hit.damage;
        target.holes = hit.holes;
      }
    }
    return target;
  }

  // A render frame (especially on a peer) can arrive after the carriage
  // has moved. Reconstruct the pose and inherited motion at impact.
  impact(index: number, now: number) {
    const trial = this.lanes[TARGETS[index].lane];
    const strike = trial?.impacts?.[index];
    const at = trial && strike ? trial.start + strike.elapsed : now;
    const target = this.target(index, at);
    const before = targetAt(index, trial, at - PHYSICS_STEP);
    return {
      ...target,
      contact: trial
        ? (strike ?? undefined)
        : this.practice?.get(TARGETS[index].plateId)?.contact,
      velocity: target.point
        .clone()
        .sub(before.point)
        .divideScalar(PHYSICS_STEP),
      spin: (target.angle - before.angle) / PHYSICS_STEP,
    };
  }
  /** Query only. The reticle and each travelled segment use the same faces. */
  trace(
    origin: Vector3,
    direction: Vector3,
    limit: number,
    now: number,
    secondsPerMetre = 0,
  ) {
    let nearest: TargetHit | null = null;
    for (const index of TARGETS.keys()) {
      let target = this.target(index, now);
      // Refine the crossing time on a moving/turning plane within this
      // short step. The disc, its facing and its rings are tested there.
      if (
        secondsPerMetre &&
        this.lanes[TARGETS[index].lane] &&
        TARGETS[index].lane > 0
      ) {
        for (let i = 0; i < 2; i++) {
          const nx = Math.sin(target.angle),
            nz = Math.cos(target.angle);
          const dot = direction.x * nx + direction.z * nz;
          if (dot >= 0) break;
          const d =
            ((target.point.x - origin.x) * nx +
              (target.point.z - origin.z) * nz) /
            dot;
          target = this.target(
            index,
            now + Math.max(0, Math.min(d, limit)) * secondsPerMetre,
          );
        }
      }
      const hit = hitTarget(
        origin,
        direction,
        target,
        nearest?.distance ?? limit,
      );
      if (hit) nearest = hit;
    }
    return nearest;
  }

  protected damagePractice(index: number, now: number, hit?: TargetHit) {
    const target = this.target(index, now);
    if (!this.world || !target.visible || this.lanes[TARGETS[index].lane])
      return false;
    // A proximity blast shatters the whole face, just as in a trial.
    const damage = hit ? damageAfterHit(target.damage, hit) : TARGET_HP;
    const holes = hit && holesAfterHit(target.holes, hit, damage);
    this.world.setRecord(PLATE_SCOPE, TARGETS[index].plateId, {
      owner: this.myId,
      time: now,
      damage,
      ...(hit && { contact: hit.contact }),
      ...(holes && { holes }),
    } satisfies PracticeHit);
    return damage === TARGET_HP;
  }

  protected credit(hit: TargetHit, now: number, scoring: boolean) {
    if (!this.canAimAt(hit.index) || (this.run && !scoring)) return;
    this.lastHitUntil = now + 0.2;
    this.lastHitPoints = scoring ? hit.points : 0;
    if (!this.run) {
      this.lastHitBroke = this.damagePractice(hit.index, now, hit);
    } else {
      const trial = recordShot(this.run, [hit], now, false);
      this.lastHitBroke = trial.damage[hit.index] === TARGET_HP;
      this.save(trial);
    }
    return hit.damage === BULLSEYE_DAMAGE ? "bullseye" : "target";
  }

  // Count attempts when fired, even if the timer expires during flight.
  protected attempt(weapon: WeaponId, now: number, shotId: string) {
    if (!this.canScore(now) || !this.run || this.run.weapon !== weapon)
      return false;
    if (this.scored.has(shotId)) return null;
    this.scored.add(shotId);
    this.save(recordShot(this.run, [], now));
    return true;
  }

  /** Instant contact for the pistol whip. */
}
