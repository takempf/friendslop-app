import { Vector3 } from "three";
import { expect, it } from "vitest";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { GunPose, ShotSpread } from "./gunPose";

it("keeps settled shots varied inside a tighter cone for the Raven and B-36", () => {
  const { falcon9, b36, dragon, cmp150 } = WEAPONS;
  expect(falcon9.restSpread).toBe(b36.restSpread);
  expect(falcon9.restSpread).toBeLessThan(dragon.restSpread);
  expect(cmp150.restSpread).toBe(dragon.restSpread);
  const forward = new Vector3(0, 0, -1);
  for (const def of Object.values(WEAPONS)) {
    const pose = new GunPose();
    const spread = new ShotSpread(def, forward);
    const radius = spread.advance(forward, 0, 0);
    expect(radius).toBe(def.restSpread);
    const offsets = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const ray = pose.shotDirection(radius);
      const offset = Math.tan(ray.angleTo(forward));
      expect(offset).toBeGreaterThan(0);
      expect(offset).toBeLessThanOrEqual(radius);
      offsets.add(offset);
    }
    expect(offsets.size).toBeGreaterThan(1);
  }
});

it("adds half as much spread for a fast turn as a sprint and takes 50% longer to settle than to expand", () => {
  const aim = new Vector3(0, 0, -1);
  const up = new Vector3(0, 1, 0);
  const def = WEAPONS.falcon9;
  const turn = new ShotSpread(def, aim);
  const sprint = new ShotSpread(def, aim);
  const both = new ShotSpread(def, aim);
  const straight = aim.clone();
  for (let i = 0; i < 30; i++) {
    aim.applyAxisAngle(up, Math.PI * PHYSICS_STEP);
    const moving = sprint.advance(straight, 1, PHYSICS_STEP) - def.restSpread;
    const turning = turn.advance(aim, 0, PHYSICS_STEP) - def.restSpread;
    const combined = both.advance(aim, 1, PHYSICS_STEP) - def.restSpread;
    expect(turning).toBeCloseTo(moving / 2, 8);
    expect(combined).toBeCloseTo(moving + turning, 8);
  }
  const peak = both.advance(aim, 0, 0) - def.restSpread;
  expect(peak).toBeCloseTo(0.06, 4);
  const elapsed = 0.1;
  const remaining = both.advance(aim, 0, elapsed) - def.restSpread;
  expect(remaining / peak).toBeCloseTo(Math.exp((-18 * elapsed) / 1.5), 6);
  for (let i = 0; i < 30; i++) both.advance(aim, 0, PHYSICS_STEP);
  expect(both.advance(aim, 0, 0)).toBe(def.restSpread);
});

it("stacks recoil on top of movement, caps bursts and recovers on the same clock", () => {
  const forward = new Vector3(0, 0, -1);
  for (const def of Object.values(WEAPONS)) {
    const spread = new ShotSpread(def, forward);
    const moving = spread.advance(forward, 1, 0.5);
    const after = spread.kick(1);
    expect(after).toBeGreaterThan(moving);
    expect(spread.advance(forward, 0, 0)).toBe(after);
    const next = spread.advance(forward, 0, 0.1);
    expect(next - def.restSpread).toBeCloseTo(
      (after - def.restSpread) * Math.exp(-1.2),
      8,
    );
    const burst = spread.kick(1);
    expect(burst - next).toBeCloseTo(after - moving, 8);
    for (let i = 0; i < 20; i++) spread.kick(1);
    const peak = spread.advance(forward, 0, 0);
    expect(spread.kick(1)).toBe(peak);
    expect(spread.advance(forward, 0, 0.6)).toBe(def.restSpread);
  }
});
