import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import { Recoil } from "@/games/firingRange/weapons/recoil";
import { HeldAim } from "./HeldAim";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
  shotImpulse,
} from "./weapons";
import { EQUIPMENT, GUNS, LAB_GUNS } from "./equipment";
import { fitsRack } from "./racks";

function cylinder() {
  const state = freshWeapon("kestrel");
  const step = (at: number, press = false, held = press) =>
    advanceWeapon(state, "kestrel", at, held, press);
  return {
    state,
    action: state.revolver!,
    step,
    reload: (at: number) => reloadWeapon(state, "kestrel", at),
  };
}
it("assigns three unique Kestrels and keeps lab and range returns separate", () => {
  expect(GUNS.filter((g) => g.variant === "kestrel").map((g) => g.id)).toEqual([
    29, 30, 31,
  ]);
  expect(LAB_GUNS.at(-1)).toBe(EQUIPMENT[31]);
  for (const g of GUNS) expect(EQUIPMENT[g.id]).toBe(g);
  expect(fitsRack(29, 30)).toBe(true);
  expect(fitsRack(29, 31)).toBe(false);
  expect(fitsRack(31, 23)).toBe(false);
});

it("kicks harder than the Raven but pushes props less than the B-36", () => {
  function rise(id: "falcon9" | "kestrel") {
    const aim = new HeldAim(),
      q = new Quaternion();
    aim.reset(WEAPONS[id], q);
    new Recoil().kick(aim, q, WEAPONS[id], 0);
    return aim.advance(new Vector3(0, 0, -1), 1 / 60).y;
  }
  expect(rise("kestrel")).toBeGreaterThan(2 * rise("falcon9"));
  expect(WEAPONS.kestrel.restSpread).toBeLessThan(WEAPONS.falcon9.restSpread);
  expect(WEAPONS.kestrel.secondary).toBe("");
  expect(shotImpulse("kestrel")).toBeGreaterThan(shotImpulse("falcon9"));
  expect(shotImpulse("kestrel")).toBeLessThan(shotImpulse("b36"));
});

it("indexes once per press, keeps cases and transfers the entire loader only on release", () => {
  const { step, state, action, reload } = cylinder();
  reload(0);
  expect(state.reloadUntil).toBe(0);
  expect(step(0, true)).toBe(1);
  expect(step(0.349, true)).toBe(0);
  expect(step(0.35, false, true)).toBe(0);
  for (let i = 1; i < 6; i++) expect(step(i * 0.35, true)).toBe(1);
  expect(action).toMatchObject({ head: 0, spent: 6, phase: "ready" });
  expect(step(2.1, true)).toBe(0);
  reload(2.3);
  expect(state.reloadUntil).toBeCloseTo(2.1 + 116 / 60);
  step(2.549);
  expect(action.spent).toBe(6);
  step(2.55);
  expect(action.ejected).toBe(6);
  step(2.7);
  expect(action).toMatchObject({ phase: "loader", spent: 0, ejected: 0 });
  step(2.7 + 35 / 60 - 0.001, true);
  expect(state.ammo).toBe(0);
  step(2.7 + 35 / 60);
  expect(state.ammo).toBe(6);
  expect(action.cue).toBe("clip");
  expect(step(2.1 + 116 / 60 - 0.001, true)).toBe(0);
  expect(step(2.1 + 116 / 60, false, true)).toBe(0);
  expect(step(2.1 + 117 / 60, true)).toBe(1);
});

it.each([
  [0.32, 3],
  [0.85, 4],
  [0.99, 4],
  [1.01, 5],
])(
  "closes on a press at %s and preserves the seated count",
  (interrupt, ammo) => {
    const { step, state, action, reload } = cylinder();
    for (const at of [0, 0.35, 0.7]) step(at, true);
    reload(1);
    let ejects = 0;
    for (let i = 0; i < 300; i++) {
      const t = i / 100;
      expect(step(1 + t, t === interrupt, t >= interrupt)).toBe(0);
      ejects += action.ejected;
    }
    expect(ejects).toBe(3);
    expect(action.phase).toBe("ready");
    expect(state.ammo).toBe(ammo);
    expect(step(4, true)).toBe(1);
    expect(action.spent).toBe(1);
    reload(4.1);
    step(4.55);
    expect(action.ejected).toBe(1);
    step(10);
    expect(state.ammo).toBe(6);
  },
);
