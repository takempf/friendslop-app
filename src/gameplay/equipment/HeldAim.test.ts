import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Recoil } from "@/games/firingRange/weapons/recoil";
import {
  advanceWeapon,
  freshWeapon,
  WEAPONS,
  type WeaponId,
} from "@/gameplay/equipment/weapons";
import { EQUIPMENT } from "./equipment";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { HeldAim, type Handling } from "./HeldAim";

const forward = new Vector3(0, 0, -1);
const level = new Quaternion();
const right = new Vector3(0.2, 0, -1).normalize();

function aiming(profile: Handling) {
  const aim = new HeldAim();
  aim.reset(profile, level);
  return aim;
}

describe("held item motion", () => {
  it("follows a turn progressively more slowly with mass and reach", () => {
    function remaining(profile: Handling) {
      const aim = aiming(profile);
      for (let i = 0; i < 3; i++) aim.advance(right, PHYSICS_STEP);
      return aim.direction.angleTo(right);
    }
    const pistol = remaining(WEAPONS.falcon9);
    const smg = remaining(WEAPONS.cmp150);
    const rifle = remaining(WEAPONS.dragon);
    const ball = remaining(EQUIPMENT[0].handling);
    expect(ball).toBeGreaterThan(0.025);
    expect(ball).toBeLessThan(pistol);
    expect(pistol).toBeLessThan(0.08);
    expect(smg).toBeGreaterThan(pistol * 1.6);
    expect(rifle).toBeGreaterThan(smg);
    expect(remaining({ ...WEAPONS.dragon, lengthM: 0.2 })).toBeLessThan(rifle);
    expect(remaining({ ...WEAPONS.dragon, massKg: 1 })).toBeLessThan(rifle);
  });

  it.each(["kestrel", "b36"] as const)(
    "doubles %s tracking delay and turn lag via trackingDelayScale",
    (id) => {
      const baselineProfile = { ...WEAPONS[id], trackingDelayScale: 1 };
      const baseline = aiming(baselineProfile);
      const scaled = aiming(WEAPONS[id]);
      expect(scaled.trackingDelay).toBeCloseTo(2 * baseline.trackingDelay, 8);
      for (let i = 0; i < 3; i++) {
        baseline.advance(right, PHYSICS_STEP);
        scaled.advance(right, PHYSICS_STEP);
      }
      expect(scaled.direction.angleTo(right)).toBeGreaterThan(
        baseline.direction.angleTo(right),
      );
    },
  );

  it("keeps fast turns in view, even at 180 degrees, and clears motion on pickup", () => {
    const aim = aiming(WEAPONS.dragon);
    for (const goal of [
      forward.clone().negate(),
      new Vector3(0, 1, 0),
      forward,
    ]) {
      aim.advance(goal, PHYSICS_STEP);
      expect(aim.direction.length()).toBeCloseTo(1, 8);
      expect(aim.direction.angleTo(goal)).toBeLessThan(0.36);
      for (let i = 0; i < 60; i++) aim.advance(goal, PHYSICS_STEP);
      expect(aim.direction.distanceTo(goal)).toBeLessThan(0.00001);
    }
    aim.kick(level, 2, 0.05);
    aim.reset(EQUIPMENT[0].handling, level);
    expect(aim.advance(forward, PHYSICS_STEP)).toEqual(forward);
  });

  it("samples between ticks without feeding presentation back into simulation", () => {
    const aim = aiming(WEAPONS.dragon);
    const reference = aiming(WEAPONS.dragon);
    for (const item of [aim, reference]) {
      item.advance(right, PHYSICS_STEP);
      new Recoil().kick(item, level, WEAPONS.dragon, 0);
    }
    const preview = new Vector3();
    for (let i = 1; i <= 4; i++) aim.sample((i * PHYSICS_STEP) / 4, preview);
    expect(preview.y).toBeGreaterThan(0);
    expect(aim.direction).toEqual(reference.direction);
    expect(aim.advance(right, PHYSICS_STEP)).toEqual(preview);
    expect(aim.direction).toEqual(reference.advance(right, PHYSICS_STEP));
  });

  it("smooths a continuing turn without changing the simulated aim or carrying the turn through a reversal", () => {
    const aim = aiming(WEAPONS.falcon9);
    const reference = aiming(WEAPONS.falcon9);
    const preview = new Vector3();
    const goal = new Vector3();
    for (let i = 1; i <= 8; i++) {
      goal.set(Math.sin(i * 0.016), 0, -Math.cos(i * 0.016));
      const start = aim.direction.clone();
      const end = reference.advance(goal, PHYSICS_STEP);
      for (const fraction of [0.25, 0.5, 0.75]) {
        aim.sample(fraction * PHYSICS_STEP, preview);
        if (i >= 3)
          expect(start.angleTo(preview) / start.angleTo(end)).toBeCloseTo(
            fraction,
            3,
          );
      }
      expect(aim.advance(goal, PHYSICS_STEP)).toEqual(end);
    }
    aim.advance(forward, PHYSICS_STEP);
    aim.sample(PHYSICS_STEP, preview);
    expect(aim.advance(forward, PHYSICS_STEP)).toEqual(preview);
  });

  it.each(["falcon9", "cmp150", "dragon"] as const)(
    "applies the %s impulse after launch, carries it into the next round and recovers",
    (id) => {
      const def = WEAPONS[id];
      const aim = aiming(def);
      const recoil = new Recoil();
      recoil.kick(aim, level, def, 0);
      expect(aim.direction).toEqual(forward);
      expect(aim.advance(right, 0)).toEqual(forward);
      expect(aim.advance(forward, PHYSICS_STEP).y).toBeGreaterThan(0);
      const residual = aim
        .advance(forward, def.interval - PHYSICS_STEP)
        .clone();
      expect(residual.y).toBeGreaterThan(0);
      recoil.kick(aim, level, def, def.interval);
      expect(aim.direction).toEqual(residual);
      for (let i = 1; i <= 60; i++)
        recoil.advance(
          aim,
          level,
          forward,
          def.interval + i * PHYSICS_STEP,
          PHYSICS_STEP,
        );
      expect(aim.direction.distanceTo(forward)).toBeLessThan(0.00001);
    },
  );

  it("gives the SMG a light individual kick that stacks in bursts and the rifle a much larger kick", () => {
    function burst(id: WeaponId) {
      const def = WEAPONS[id];
      const state = freshWeapon(id);
      const aim = aiming(def);
      const recoil = new Recoil();
      let first = 0,
        peak = 0;
      for (let i = 0; i < 60; i++) {
        const now = i * PHYSICS_STEP;
        recoil.advance(aim, level, forward, now, PHYSICS_STEP);
        if (state.shots === 1) first = Math.max(first, aim.direction.y);
        peak = Math.max(peak, aim.direction.y);
        if (advanceWeapon(state, id, now, true, i === 0))
          recoil.kick(aim, level, def, now);
      }
      return { first, peak };
    }
    const pistol = burst("falcon9");
    const smg = burst("cmp150");
    const rifle = burst("dragon");
    expect(pistol.first).toBeLessThan(0.02);
    expect(smg.first / pistol.first).toBeCloseTo(1, 0);
    expect(smg.peak).toBeGreaterThan(smg.first * 1.5);
    expect(rifle.first).toBeGreaterThan(2.5 * smg.first);
    expect(rifle.peak).toBeGreaterThan(2.5 * smg.peak);
  });

  describe("auto aim", () => {
    const target = new Vector3(0.12, 0.05, -1).normalize();
    /** Seconds until this share of the swing is done, and the path taken. */
    function swing(profile: Handling, share: number, assisted: boolean) {
      const aim = aiming(profile);
      const goal = new Vector3();
      const total = forward.angleTo(target);
      const path = [total];
      const dt = 1 / 960;
      while (path.at(-1)! > (1 - share) * total) {
        if (assisted) aim.steer(forward, target, 3, dt, goal);
        else goal.copy(target);
        path.push(aim.advance(goal, dt).angleTo(target));
      }
      return { time: path.length * dt, path };
    }

    it.each([
      ["ball", EQUIPMENT[0].handling],
      ["Raven", WEAPONS.falcon9],
      ["Kestrel", WEAPONS.kestrel],
      ["CMP", WEAPONS.cmp150],
      ["Dragon", WEAPONS.dragon],
      ["Drahov", WEAPONS.b36],
    ] as const)(
      "swings the %s half as fast, quickly at first and gently at the end",
      (_, profile) => {
        const auto = swing(profile, 0.9, true);
        const ratio = auto.time / swing(profile, 0.9, false).time;
        expect(ratio).toBeGreaterThan(1.9);
        expect(ratio).toBeLessThan(2.3);
        const { path, time } = swing(profile, 0.99, true);
        const half = path.findIndex((left) => left < path[0] / 2) / path.length;
        expect(half).toBeLessThan(0.4);
        expect(time).toBeLessThan(6.5 * aiming(profile).trackingDelay);
        // It never overshoots the target or doubles back.
        for (let i = 1; i < path.length; i++)
          expect(path[i]).toBeLessThanOrEqual(path[i - 1] + 1e-9);
      },
    );

    it("follows a settled target and the player's own turns without extra lag", () => {
      const aim = aiming(WEAPONS.dragon);
      const goal = new Vector3();
      for (let i = 0; i < 60; i++)
        aim.steer(forward, target, 3, PHYSICS_STEP, goal);
      expect(goal.distanceTo(target)).toBeLessThan(1e-9);
      const moved = new Vector3(0.2, 0.05, -1).normalize();
      aim.steer(right, moved, 3, PHYSICS_STEP, goal);
      expect(goal.distanceTo(moved)).toBeLessThan(1e-9);
      // A turn while the ease is under way moves the item just as far.
      aim.reset(WEAPONS.dragon, level);
      aim.steer(forward, forward, 3, PHYSICS_STEP, goal);
      aim.steer(right, right, 3, PHYSICS_STEP, goal);
      expect(goal.distanceTo(right)).toBeLessThan(1e-9);
      aim.steer(right, right, -1, PHYSICS_STEP, goal);
      expect(goal.distanceTo(right)).toBeLessThan(1e-9);
    });

    it("keeps extra zero-time actions from restarting the ease", () => {
      const aim = aiming(WEAPONS.kestrel),
        ref = aiming(WEAPONS.kestrel);
      const actual = new Vector3(),
        expected = new Vector3();
      for (let i = 0; i < 8; i++) {
        aim.steer(forward, target, 3, PHYSICS_STEP, actual);
        ref.steer(forward, target, 3, PHYSICS_STEP, expected);
        aim.steer(forward, right, 2, 0, actual);
      }
      expect(actual.distanceTo(expected)).toBeLessThan(1e-9);
    });

    it("changes and drops targets without a jump, and forgets them on pickup", () => {
      const aim = aiming(WEAPONS.dragon);
      const goal = new Vector3(),
        last = new Vector3();
      for (let i = 0; i < 6; i++)
        aim.steer(forward, target, 3, PHYSICS_STEP, last);
      aim.steer(forward, right, 4, 0, goal);
      expect(goal.distanceTo(last)).toBeLessThan(0.002);
      aim.steer(forward, forward, -1, 0, goal);
      expect(goal.distanceTo(last)).toBeLessThan(0.002);
      for (let i = 0; i < 60; i++)
        aim.steer(forward, forward, -1, PHYSICS_STEP, goal);
      expect(goal.distanceTo(forward)).toBeLessThan(1e-9);
      aim.steer(forward, target, 3, 0, goal);
      aim.reset(WEAPONS.dragon, level);
      aim.steer(forward, forward, -1, 0, goal);
      expect(goal).toEqual(forward);
    });
  });
});
