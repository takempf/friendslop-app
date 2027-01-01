import { expect, it } from "vitest";
import { Quaternion } from "three";
import { HeldAim } from "./HeldAim";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
  shotImpulse,
  stoneImpact,
} from "./weapons";

function rifle(ammo = 5) {
  const state = freshWeapon("b36");
  state.ammo = ammo;
  const bolt = state.bolt!;
  bolt.resume(state, undefined, 0);
  return {
    state,
    bolt,
    tick: (time: number, press = false) =>
      advanceWeapon(state, "b36", time, true, press),
    reload: (time: number) => reloadWeapon(state, "b36", time),
  };
}

it("extracts once per shot, requires a new press and stops open on the fifth", () => {
  const { tick, bolt, state } = rifle();
  for (let i = 0; i < 5; i++) {
    const t = i * 0.9;
    expect(tick(t, true)).toBe(1);
    expect(tick(t + 0.3, i < 4)).toBe(0);
    expect(bolt.cue).toBeUndefined();
    expect(tick(t + 0.5)).toBe(0);
    expect(bolt.cue).toBe("eject");
    expect(tick(t + 0.5)).toBe(0);
    expect(bolt.cue).toBeUndefined();
    expect(bolt.phase).toBe(i === 4 ? "open" : "close");
    if (i < 4) expect(tick(t + 0.89, true)).toBe(0);
  }
  expect(tick(6)).toBe(0);
  expect(bolt.phase).toBe("open");
  expect(tick(7, true)).toBe(0);
  expect(bolt.phase).toBe("clip");
  expect(state.reloadUntil).toBeCloseTo(9.2);
  tick(7.2);
  expect(bolt.cue).toBeUndefined();
  tick(7.8);
  expect(bolt.cue).toBe("align");
  tick(8.09);
  expect(state.ammo).toBe(0);
  tick(8.1);
  expect(bolt.cue).toBe("clip");
  expect(state.ammo).toBe(5);
  expect(tick(8.7, true)).toBe(0);
  expect(bolt.cue).toBe("reset");
  expect(tick(9, true)).toBe(0);
  expect(bolt.cue).toBe("shut");
  expect(tick(9.19, true)).toBe(0);
  expect(tick(9.2, true)).toBe(1);
});

it("seats exactly one clip when a tick spans the entire reload", () => {
  const { tick, reload, state, bolt } = rifle(0);
  reload(1);
  tick(3.25);
  expect(state).toMatchObject({ ammo: 5, reloadUntil: 0 });
  expect(bolt.phase).toBe("ready");
  expect(bolt.cue).toBe("shut");
  tick(3.26);
  expect(bolt.cue).toBeUndefined();
  expect(state.ammo).toBe(5);
});

it("queues reload during extraction and stops after the current single on fire", () => {
  const { tick, reload, bolt, state } = rifle(3);
  tick(0, true);
  reload(0.2);
  tick(0.5);
  expect(bolt.phase).toBe("single");
  expect(bolt.cue).toBe("eject");
  reload(0.51);
  expect(tick(0.7, true)).toBe(0);
  expect(state.ammo).toBe(2);
  tick(0.788);
  expect(bolt.cue).toBe("single");
  expect(state.ammo).toBe(3);
  tick(0.9);
  expect(bolt.phase).toBe("close");
  expect(tick(1.3)).toBe(0);
  expect(state).toMatchObject({
    ammo: 3,
    reloadUntil: 0,
    shots: 1,
  });
  expect(tick(1.31, true)).toBe(1);
});

it("finishes a return stroke before topping off every missing round", () => {
  const { tick, reload, bolt, state } = rifle(3);
  tick(0, true);
  tick(0.53);
  reload(0.6);
  tick(0.9);
  expect(bolt.phase).toBe("lift");
  tick(1.4);
  expect(bolt.phase).toBe("single");
  tick(2.2);
  expect(state.ammo).toBe(4);
  tick(3);
  expect(state).toMatchObject({ ammo: 5, reloadUntil: 0 });
  expect(bolt.phase).toBe("ready");
});

it("pushes twice as hard as the Dragon with 2× tracking delay and bounded debris", () => {
  const delay = (def: typeof WEAPONS.b36) => {
    const aim = new HeldAim();
    aim.reset(def, new Quaternion());
    return aim.trackingDelay;
  };
  expect(delay(WEAPONS.b36)).toBeCloseTo(
    2 * delay({ ...WEAPONS.b36, trackingDelayScale: 1 }),
    8,
  );
  expect(shotImpulse("b36")).toBeCloseTo(2 * shotImpulse("dragon"));
  expect(stoneImpact("b36").fracture).toBeGreaterThan(
    stoneImpact("dragon").fracture,
  );
  expect(stoneImpact("b36").chunks).toBe(stoneImpact("dragon").chunks);
});
