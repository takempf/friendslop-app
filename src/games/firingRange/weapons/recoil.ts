import { Vector3, type Quaternion } from "three";
import type { HeldAim } from "@/gameplay/equipment/HeldAim";
import { randomStream } from "@/world/summit/architecture/geometry";
import type { WeaponDefinition } from "@/gameplay/equipment/weapons";

// Slower weapons can start to refill before the next legal shot.
const REST_DELAY = 0.18;
const REFILL_SECONDS = 1.2;
// At standard strength a full reserve absorbs seven rifle rounds or
// fourteen machine pistol rounds. Lighter rounds still cost some effort.
const ENDURANCE = 18;
const MAX_DRIFT = 0.15; // tangent of the maximum angle away from the requested aim

/** One per shooter. Only a launched round spends stamina or draws variation.
 * Simulation time includes reloads and time spent holding something else. */
export class Recoil {
  private readonly random = randomStream(7321);
  private readonly drift = new Vector3();
  private readonly target = new Vector3();
  private remaining = 1;
  private lastShot = 0;
  private recoveryRate = 0;

  stamina(now: number) {
    const rest = Math.max(0, now - this.lastShot - REST_DELAY);
    return Math.min(1, this.remaining + rest / REFILL_SECONDS);
  }

  private uncorrected(now: number) {
    // Integrate stamina from the last shot, including the linear refill.
    // This gives the same correction even if the gun was put down.
    const age = now - this.lastShot;
    const rest = Math.max(0, age - REST_DELAY);
    const gained = this.stamina(now) - this.remaining;
    const effort =
      this.remaining * age + gained * (rest - 0.5 * gained * REFILL_SECONDS);
    return Math.exp(-this.recoveryRate * effort);
  }

  /** The spring absorbs the brief jolt. The arms must actively correct the
   * remaining displacement, so even exhausted players can still aim down. */
  advance(
    aim: HeldAim,
    view: Quaternion,
    goal: Vector3,
    now: number,
    delta: number,
  ) {
    if (this.drift.lengthSq() === 0) return aim.advance(goal, delta);
    this.target
      .copy(this.drift)
      .multiplyScalar(this.uncorrected(now))
      .applyQuaternion(view)
      .add(goal)
      .normalize();
    return aim.advance(this.target, delta);
  }

  /** Apply after launch so every round leaves the visible bore. */
  kick(
    aim: HeldAim,
    view: Quaternion,
    def: WeaponDefinition,
    now: number,
    armStrength = 1,
  ) {
    const strength = Math.max(0.25, armStrength);
    const stamina = this.stamina(now);
    // Preserve the first few shots. Loss of control accelerates near empty.
    const fatigue = (1 - stamina) ** 2;
    const impulse = def.impulse / (1 + def.massKg * def.lengthM);
    const kick = (impulse * (1 + 0.45 * fatigue)) / Math.sqrt(strength);
    const up = kick * (1 + (2 * this.random() - 1) * (0.09 + 0.14 * fatigue));
    const side = kick * (2 * this.random() - 1) * (0.18 + 0.25 * fatigue);
    aim.kick(view, up, side);

    // Convert angular velocity to displacement over the spring response.
    // Soften the climb near the limit, leaving room for the next jolt.
    const response = aim.trackingDelay / 2;
    const drift = response * 0.13 * fatigue;
    this.drift.multiplyScalar(this.uncorrected(now));
    this.drift.y += up * drift * (1 - this.drift.y / MAX_DRIFT);
    this.drift.x += side * drift;
    this.drift.clampLength(0, MAX_DRIFT);
    this.recoveryRate = strength / response;
    const cost =
      def.staminaCost === undefined
        ? Math.sqrt(def.impulse) / (ENDURANCE * strength)
        : def.staminaCost / strength;
    this.remaining = Math.max(0, stamina - cost);
    this.lastShot = now;
    // Use the same strength and fatigue for spread, before random pitch/yaw.
    return kick;
  }
}
