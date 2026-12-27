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
  expect(state.reloadUntil).toBeCloseTo(2.1 + 224 / 60);
  expect(WEAPONS.kestrel.reloadSeconds).toBeCloseTo(224 / 60);
  const beats = [],
    contacts = [];
  for (let i = 0; i <= 224; i++) {
    const phase = action.phase;
    step(2.1 + i / 60);
    if (action.phase !== phase) beats.push([i, action.phase]);
    if (action.cue) contacts.push([i, action.cue]);
    expect(action.ejected).toBe(i === 52 ? 6 : 0);
    expect(state.ammo).toBe(i < 112 ? 0 : 6);
    step(2.1 + i / 60);
    expect(action.cue).toBeUndefined();
  }
  expect(beats).toEqual([
    [38, "eject"],
    [64, "loader"],
    [138, "close"],
    [160, "spin"],
    [208, "raise"],
    [224, "ready"],
  ]);
  expect(contacts).toEqual([
    [30, "pop"],
    [52, "eject"],
    [112, "clip"],
    [153, "shut"],
    ...[171, 175, 180, 186, 194, 204].map((i) => [i, "spin"]),
  ]);
  expect(step(6, true)).toBe(1);
});

it.each([0, 1, 2, 3, 4, 5])(
  "omits the extraction beat after a handoff with %i live and no cases",
  (ammo) => {
    const { step, state, action, reload } = cylinder();
    state.ammo = ammo;
    reload(0);
    const end = ammo ? 124 + 36 * (6 - ammo) : 198;
    expect(state.reloadUntil * 60).toBeCloseTo(end);
    const seats = [];
    for (let i = 0; i <= end; i++) {
      step(i / 60);
      expect(action.phase).not.toBe("eject");
      if (action.cue === "single" || action.cue === "clip") seats.push(i);
    }
    expect(seats).toEqual(
      ammo ? Array.from({ length: 6 - ammo }, (_, i) => 62 + i * 36) : [86],
    );
    expect(action.phase).toBe("ready");
    expect(state.ammo).toBe(6);
  },
);

it.each([0, 1, 4])(
  "interrupts on every tick with %i live, completing only the stroke in hand",
  (ammo) => {
    const loadEnd = 64 + (ammo ? 36 * (6 - ammo) : 74);
    const spin = loadEnd + 22,
      end = spin + 48 + 16;
    for (let when = 0; when < end; when++) {
      const { step, state, action, reload } = cylinder();
      state.ammo = ammo;
      action.spent = 6 - ammo;
      action.head = 3;
      reload(0);
      let ejected = 0,
        latched = 0,
        after = 0;
      for (let i = 0; i <= end; i++) {
        step(i / 60, i === when, i >= when);
        ejected += action.ejected;
        if (action.cue === "shut") latched++;
        if (action.cue === "spin" && i >= when) after++;
        if (!state.reloadUntil) {
          expect(i).toBeLessThanOrEqual(end);
          if (when > spin) expect(i - when).toBeLessThanOrEqual(16);
          break;
        }
      }
      // Until the loader is on its way, an empty gun ignores the press.
      const ignored = !ammo && when <= 64;
      expect(
        [action.phase, action.head, latched, after],
        "press " + when,
      ).toEqual(["ready", 3, 1, ignored ? 6 : 0]);
      expect(action.spent + ejected).toBe(6 - ammo);
      expect(ejected).toBe(when <= 38 && !ignored ? 0 : 6 - ammo);
      const loaded = !ammo ? 6 : when <= 64 ? 0 : Math.ceil((when - 64) / 36);
      expect(state.ammo).toBe(Math.min(6, ammo + loaded));
      if (state.ammo) {
        expect(step(7, true)).toBe(1);
        expect(action.head).toBe(4);
      }
    }
  },
);

it("still loads an empty gun when the trigger is mashed", () => {
  const { step, state, action } = cylinder();
  state.ammo = 0;
  action.spent = 6;
  let shot = 0;
  for (let i = 0; i < 300 && !shot; i++) shot = step(i / 60, i % 7 === 0);
  expect(shot).toBe(1);
  expect(state.ammo).toBe(5);
});
