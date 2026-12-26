import { describe, expect, it } from "vitest";
import { advanceWeapon, freshWeapon, reloadWeapon, WEAPONS } from "./weapons";

describe("held firearms", () => {
  it("requires a fresh press for every pistol shot", () => {
    const s = freshWeapon("falcon9");
    expect(advanceWeapon(s, "falcon9", 0, true, true)).toBe(1);
    for (let i = 1; i < 120; i++)
      expect(advanceWeapon(s, "falcon9", i / 60, true, false)).toBe(0);
    expect(s.ammo).toBe(7);
    expect(advanceWeapon(s, "falcon9", 2, true, true)).toBe(1);
  });
  it.each([30, 60, 144, 240])("keeps automatic cadence at %i Hz", (hz) => {
    const s = freshWeapon("cmp150");
    for (let i = 0; i <= hz; i++)
      advanceWeapon(s, "cmp150", i / hz, true, i === 0);
    expect(s.shots).toBe(14);
    expect(s.ammo).toBe(18);
  });
  it("blocks firing during a partial reload and fills the magazine at completion", () => {
    const s = freshWeapon("falcon9");
    s.ammo = 2;
    reloadWeapon(s, "falcon9", 10);
    expect(advanceWeapon(s, "falcon9", 11, true, true)).toBe(0);
    expect(s.ammo).toBe(2);
    advanceWeapon(s, "falcon9", 12, false, false);
    expect(s.ammo).toBe(8);
    reloadWeapon(s, "falcon9", 13);
    expect(s.reloadUntil).toBe(0);
  });
  it("does not bank automatic shots while the magazine is out", () => {
    const state = freshWeapon("cmp150");
    state.ammo = 0;
    expect(advanceWeapon(state, "cmp150", 0, true, true)).toBe(0);
    for (let tick = 1; tick < 87; tick++)
      expect(advanceWeapon(state, "cmp150", tick / 60, true, false)).toBe(0);
    expect(advanceWeapon(state, "cmp150", 87 / 60, true, false)).toBe(1);
    expect(state.ammo).toBe(31);
  });
  it("cannot overfill the magazine or delay a reload by repeating the request", () => {
    const s = freshWeapon("dragon");
    s.ammo = 0;
    reloadWeapon(s, "dragon", 1);
    const end = s.reloadUntil;
    reloadWeapon(s, "dragon", 2);
    expect(s.reloadUntil).toBe(end);
    advanceWeapon(s, "dragon", end, false, false);
    expect(s.ammo).toBe(WEAPONS.dragon.magazine);
  });
  it.each(["falcon9", "dragon", "cmp150", "b36", "kestrel"] as const)(
    "keeps reloading %s after twelve full magazines",
    (id) => {
      const state = freshWeapon(id);
      const { magazine, interval } = WEAPONS[id];
      let now = 0;
      for (let load = 0; load < 12; load++) {
        for (let i = 0; i < magazine; i++) {
          expect(advanceWeapon(state, id, now, true, true)).toBe(1);
          now += interval;
          advanceWeapon(state, id, now, false, false);
        }
        expect(state.ammo).toBe(0);
        expect(advanceWeapon(state, id, now, true, true)).toBe(0);
        expect(state.reloadUntil).toBeGreaterThan(now);
        now = state.reloadUntil;
        advanceWeapon(state, id, now, false, false);
        expect(state.ammo).toBe(magazine);
      }
      expect(state.shots).toBe(12 * magazine);
    },
  );
  it("starts with one shot when pressed at a real wall-clock timestamp", () => {
    const s = freshWeapon("dragon");
    expect(advanceWeapon(s, "dragon", 1800000000, true, true)).toBe(1);
  });
  it("does not dump a magazine when returning after a long stall", () => {
    const s = freshWeapon("dragon");
    expect(advanceWeapon(s, "dragon", 0, true, true)).toBe(1);
    expect(advanceWeapon(s, "dragon", 1000, true, false)).toBe(1);
    expect(advanceWeapon(s, "dragon", 1000 + 1 / 60, true, false)).toBe(0);
  });
});
