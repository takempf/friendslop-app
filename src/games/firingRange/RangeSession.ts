import { LAB_SCOPE, inLab } from "@/constants/lab";
import { LANE_TARGETS, TARGETS } from "@/constants/range";
import { GRAVITY } from "@/constants/physics";
import { strikePlates } from "@/world/summit/plates";
import { Vector3 } from "three";
import { TARGET_HP, recordShot, type TargetHit } from "./trials/trials";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import {
  shotImpulse,
  WEAPONS,
  type WeaponId,
} from "@/gameplay/equipment/weapons";
import {
  flightPosition,
  MAX_DISTANCE,
  type Cast,
  type Contact,
} from "./ballistics/ballistics";

import {
  SHOT_SCOPE,
  IMPACT_SCOPE,
  RELOAD_SCOPE,
} from "@/gameplay/impacts/events";
import { RangeTrials } from "./RangeTrials";

/** Owns projectile simulation and sends effects for the local shooter. */
export class RangeSession extends RangeTrials {
  private readonly segmentStart = new Vector3();
  private readonly segmentDirection = new Vector3();
  shoot(
    origin: Vector3,
    direction: Vector3,
    limit: number,
    now: number,
    weapon: WeaponId,
    shotId: string = `${weapon}:${now}`,
    cast?: Cast,
  ): TargetHit | null {
    const scoring = this.attempt(weapon, now, shotId);
    if (scoring === null) return null;
    const contact: Contact = {};
    const wall = cast?.(origin, direction, limit, contact);
    const hit = this.trace(origin, direction, wall ?? limit, now);
    if (!hit && wall !== undefined) {
      this.effect(
        origin,
        origin.clone().addScaledVector(direction, wall),
        weapon,
        now,
        false,
        shotId,
        contact,
        "melee",
      );
    }
    if (hit) {
      const kind = this.credit(hit, now, scoring);
      if (kind)
        this.effect(origin, hit.point, weapon, now, false, shotId, {}, kind);
    }
    return hit;
  }

  reloadAction(weapon: WeaponId, position: Vector3) {
    this.world?.emit(RELOAD_SCOPE, {
      id: `${this.myId}:${++this.effectSequence}:${this.stepTime}`,
      time: this.stepTime,
      from: position.toArray(),
      weapon,
    });
  }

  launch(
    weapon: WeaponId,
    shotId: string,
    eye: Vector3,
    muzzle: Vector3,
    direction: Vector3,
    cast: Cast,
    right?: Vector3,
  ) {
    const time = this.stepTime;
    const scoring = this.attempt(weapon, time, shotId);
    if (scoring === null) return;
    const id = `${this.myId}:${++this.effectSequence}:${time}`;
    const velocity = direction.clone().multiplyScalar(WEAPONS[weapon].speed);
    this.world?.emit(SHOT_SCOPE, {
      id,
      owner: this.myId,
      time,
      weapon,
      from: muzzle.toArray(),
      velocity: velocity.toArray(),
      ...(right && {
        right: right.toArray(),
        shooterVelocity: this.playerVelocity.toArray(),
      }),
    });
    // Check the eye-to-muzzle segment too, including moving cover.
    const reach = muzzle.clone().sub(eye);
    const length = reach.length();
    const contact: Contact = {};
    const blocked = cast(eye, reach.normalize(), length, contact);
    if (blocked !== undefined) {
      // The eye-to-muzzle probe locates the obstruction. The bore still
      // determines the angle at which the round strikes it.
      contact.incoming = direction.toArray();
      this.effect(
        eye,
        reach.multiplyScalar(blocked).add(eye),
        weapon,
        time,
        false,
        id,
        contact,
      );
      return;
    }
    this.bullets.push({
      id,
      weapon,
      time,
      trialId: this.run?.id,
      scoring,
      origin: muzzle.clone(),
      velocity,
      age: 0,
    });
  }

  advanceBullets(now: number, cast: Cast) {
    const start = this.segmentStart,
      direction = this.segmentDirection;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i];
      const { origin, velocity, weapon, time, trialId, id } = bullet;
      const life = MAX_DISTANCE / WEAPONS[weapon].speed;
      const until = Math.min(now - time, life);
      let stopped = false;
      while (bullet.age < until) {
        const age = bullet.age;
        bullet.age = Math.min(until, age + PHYSICS_STEP);
        flightPosition(origin, velocity, age, start);
        flightPosition(origin, velocity, bullet.age, direction).sub(start);
        const distance = direction.length();
        if (distance < 1e-8) continue;
        direction.normalize();
        const contact: Contact = {};
        const wall = cast(start, direction, distance, contact);
        const secondsPerMetre = (bullet.age - age) / distance;
        const hit =
          trialId === this.run?.id
            ? this.trace(
                start,
                direction,
                wall ?? distance,
                time + age,
                secondsPerMetre,
              )
            : null;
        const travel = hit?.distance ?? wall;
        if (travel === undefined) continue;
        const flight = age + travel * secondsPerMetre;
        const at = time + flight;
        const tangent = velocity.clone();
        tangent.y += GRAVITY * flight;
        const incoming = tangent.normalize().toArray();
        const point = hit?.point ?? direction.multiplyScalar(travel).add(start);
        if (hit) {
          hit.bullet = true;
          hit.contact.incoming = incoming;
          hit.contact.impulse = shotImpulse(weapon);
        } else contact.incoming = incoming;
        const kind = hit
          ? this.credit(hit, at, bullet.scoring && this.canScore(at))
          : undefined;
        this.effect(
          origin,
          point,
          weapon,
          at,
          false,
          id,
          hit ? undefined : contact,
          kind,
        );
        stopped = true;
        break;
      }
      if (stopped || bullet.age >= life) this.bullets.splice(i, 1);
    }
  }
  launchMine(token: string, now: number) {
    if (
      !this.canScore(now) ||
      this.run?.weapon !== "dragon" ||
      this.scored.has(token) ||
      this.run.pendingMines.includes(token)
    )
      return;
    this.scored.add(token);
    const trial = recordShot(this.run, [], now);
    this.save({ ...trial, pendingMines: [...trial.pendingMines, token] });
  }
  explode(
    position: Vector3,
    now: number,
    trialId: string | undefined,
    token?: string,
  ) {
    if (this.canScore(now) && this.run && this.run.id === trialId && token) {
      // Consuming the token also suppresses duplicate explosions and effects.
      if (!this.run.pendingMines.includes(token)) return;
      const hits = LANE_TARGETS[this.run.lane]
        .map((i) => this.target(i, now))
        .filter((t) => t.visible && t.point.distanceTo(position) <= 4)
        .map((t) => ({
          index: t.index,
          points: 10,
          damage: TARGET_HP,
          distance: t.point.distanceTo(position),
          point: t.point,
          contact: { x: 0, y: 0 },
        }));
      const trial = {
        ...this.run,
        pendingMines: this.run.pendingMines.filter((id) => id !== token),
      };
      this.save(recordShot(trial, hits, now, false));
      this.recoverUntil = now + 10;
    } else if (!trialId && !this.run && this.world) {
      for (const i of TARGETS.keys()) {
        const target = this.target(i, now);
        if (target.visible && target.point.distanceToSquared(position) <= 16)
          this.damagePractice(i, now);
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
    id = `${this.myId}:${++this.effectSequence}:${now}`,
    {
      prop,
      face,
      normal,
      localPoint,
      surface,
      incoming,
      worldNormal,
      trimPoint,
    }: Contact = {},
    kind?: "melee" | "target" | "bullseye",
  ) {
    if (kind !== "melee")
      strikePlates(
        this.world,
        this.myId,
        to,
        now,
        explosion ? 4 : 0,
        incoming,
        shotImpulse(weapon),
      );
    this.world?.emit(explosion ? SHOT_SCOPE : IMPACT_SCOPE, {
      id,
      owner: this.myId,
      from: from.toArray(),
      to: trimPoint ?? to.toArray(),
      weapon,
      time: now,
      explosion,
      ...(kind && { kind }),
      ...(surface && { surface }),
      ...(prop === undefined ? {} : { prop }),
      ...(face === undefined ? {} : { face }),
      ...(!kind &&
        !explosion &&
        incoming && {
          incoming,
          ...(worldNormal && { worldNormal }),
        }),
      ...(normal &&
        !kind &&
        !explosion && { normal, ...(localPoint && { localPoint }) }),
      ...(explosion || prop !== undefined || inLab(to)
        ? { labEpoch: this.world.epoch(LAB_SCOPE) }
        : {}),
    });
  }
}
