import { Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { HeldAim } from "@/gameplay/equipment/HeldAim";
import { Recoil } from "./recoil";
import { WEAPONS } from "@/gameplay/equipment/weapons";

const level = new Quaternion();
const forward = new Vector3(0, 0, -1);
const rifle = WEAPONS.dragon;

function shooter() {
  const aim = new HeldAim();
  aim.reset(rifle, level);
  return { aim, recoil: new Recoil() };
}

describe("arm stamina", () => {
  it("scales the initial kick and the effort to absorb it with impulse and strength", () => {
    function fire(impulse: number, strength: number) {
      const { aim, recoil } = shooter();
      recoil.kick(aim, level, { ...rifle, impulse }, 0, strength);
      aim.advance(forward, PHYSICS_STEP);
      return { rise: aim.direction.y, remaining: recoil.stamina(0) };
    }
    const normal = fire(rifle.impulse, 1);
    for (const easier of [
      fire(rifle.impulse / 2, 1),
      fire(rifle.impulse, 1.5),
    ]) {
      expect(easier.rise).toBeLessThan(normal.rise);
      expect(easier.remaining).toBeGreaterThan(normal.remaining);
    }
  });

  it("loses automatic correction during sustained fire and recovers during a pause", () => {
    const { aim, recoil } = shooter();
    const rises: number[] = [];
    for (let tick = 0; tick <= 90; tick++) {
      const now = tick * PHYSICS_STEP;
      recoil.advance(aim, level, forward, now, PHYSICS_STEP);
      if (tick % 6 !== 0) continue;
      rises.push(aim.direction.y);
      if (tick >= 42) expect(recoil.stamina(now)).toBe(0);
      recoil.kick(aim, level, rifle, now);
    }
    expect(rises[3]).toBeLessThan(0.08);
    expect(rises[15]).toBeGreaterThan(2 * rises[3]);
    expect(recoil.stamina(1.65)).toBe(0);
    expect(recoil.stamina(2)).toBeGreaterThan(0);
    expect(recoil.stamina(2)).toBeLessThan(1);
    for (let tick = 91; tick <= 198; tick++) {
      recoil.advance(aim, level, forward, tick * PHYSICS_STEP, PHYSICS_STEP);
      if (tick === 100) expect(aim.direction.y).toBeGreaterThan(rises[3]);
    }
    expect(recoil.stamina(3.3)).toBe(1);
    expect(aim.direction.distanceTo(forward)).toBeLessThan(0.00001);
  });

  it("carries fatigue through a weapon swap and counts time spent empty-handed", () => {
    function swap(putDown: boolean) {
      const { aim, recoil } = shooter();
      for (let i = 0; i <= 10; i++)
        recoil.kick(aim, level, rifle, i * rifle.interval);
      if (!putDown)
        for (let tick = 61; tick < 90; tick++)
          recoil.advance(
            aim,
            level,
            forward,
            tick * PHYSICS_STEP,
            PHYSICS_STEP,
          );
      aim.reset(WEAPONS.falcon9, level);
      recoil.advance(aim, level, forward, 1.5, PHYSICS_STEP);
      recoil.kick(aim, level, WEAPONS.falcon9, 1.5);
      recoil.advance(aim, level, forward, 1.5 + PHYSICS_STEP, PHYSICS_STEP);
      return { direction: aim.direction, stamina: recoil.stamina(1.5) };
    }
    const rested = swap(true);
    expect(rested).toEqual(swap(false));
    expect(rested.stamina).toBeGreaterThan(0);
    expect(rested.stamina).toBeLessThan(0.5);
    expect(shooter().recoil.stamina(1.5)).toBe(1);
  });

  it("varies pitch and both sides reproducibly, with wider kicks when tired", () => {
    function sample(interval: number) {
      const { aim, recoil } = shooter();
      const kicks = vi.spyOn(aim, "kick");
      for (let i = 0; i < 30; i++) recoil.kick(aim, level, rifle, i * interval);
      const shots = kicks.mock.calls.slice(8);
      const up = shots.map(([, pitch]) => pitch);
      const side = shots.map(([, , yaw]) => yaw);
      return { up, side };
    }
    const fresh = sample(2);
    const tired = sample(rifle.interval);
    expect(sample(rifle.interval)).toEqual(tired);
    expect(Math.min(...fresh.up)).toBeGreaterThan(0);
    expect(Math.max(...fresh.up)).toBeGreaterThan(1.1 * Math.min(...fresh.up));
    expect(Math.min(...fresh.side)).toBeLessThan(0);
    expect(Math.max(...fresh.side)).toBeGreaterThan(0);
    const span = (values: number[]) =>
      Math.max(...values) - Math.min(...values);
    expect(span(tired.up)).toBeGreaterThan(2 * span(fresh.up));
    expect(span(tired.side)).toBeGreaterThan(2 * span(fresh.side));
  });
});

it("spends Kestrel reserve at full cadence, retains fatigue on a swap and recovers between paced shots", () => {
  const def = WEAPONS.kestrel;
  function series(spacing: number, strength = 1) {
    const { aim, recoil } = shooter();
    aim.reset(def, level);
    return Array.from({ length: 6 }, (_, i) => {
      const t = i * spacing;
      const before = recoil.stamina(t);
      recoil.kick(aim, level, def, t, strength);
      return before;
    });
  }
  const rapid = series(def.interval);
  expect(rapid[1]).toBeCloseTo(0.812, 3);
  expect(rapid[3]).toBeLessThan(0.45);
  expect(rapid[5]).toBeCloseTo(0.142, 3);
  expect(series(def.interval, 1.5)[5]).toBeGreaterThan(0.6);
  expect(series(0.5)[5]).toBeCloseTo(0.683, 3);
  expect(series(0.7)).toEqual([1, 1, 1, 1, 1, 1]);
  expect(series(1)).toEqual(series(0.7));
  const { aim, recoil } = shooter();
  aim.reset(def, level);
  recoil.kick(aim, level, def, 0);
  aim.reset(WEAPONS.falcon9, level);
  expect(recoil.stamina(0.1)).toBeCloseTo(0.67);
  recoil.kick(aim, level, WEAPONS.falcon9, 0.1);
  expect(recoil.stamina(0.1)).toBeCloseTo(
    0.67 - Math.sqrt(WEAPONS.falcon9.impulse) / 18,
  );
  expect(recoil.stamina(1.5)).toBe(1);
});
