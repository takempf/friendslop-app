import { describe, expect, it } from "vitest";
import {
  compareSnapshots,
  transferGunData,
  validSnapshot,
  type OwnedSnapshot,
} from "./replication";
const state: OwnedSnapshot = {
  ownerId: 10,
  ownerVersion: 1,
  sequence: 5,
  pos: [0, 1, 2],
  rot: [0, 0, 0, 1],
  vel: [0, 0, 0],
  angvel: [0, 0, 0],
};
describe("equipment ownership", () => {
  it("resolves simultaneous pickups by the same peer id on both clients", () => {
    const other = { ...state, ownerId: 20, sequence: 1 };
    expect(compareSnapshots(other, state)).toBeGreaterThan(0);
    expect(compareSnapshots(state, other)).toBeLessThan(0);
  });
  it("gives a new ownership epoch precedence over old packet sequences", () => {
    expect(
      compareSnapshots(
        { ...state, ownerVersion: 2, ownerId: 1, sequence: 1 },
        { ...state, sequence: 10000 },
      ),
    ).toBeGreaterThan(0);
  });
  it("rejects reordered motion within an epoch", () => {
    expect(compareSnapshots({ ...state, sequence: 4 }, state)).toBeLessThan(0);
  });
  it("rejects corrupt transform and version data", () => {
    expect(validSnapshot(state)).toBe(true);
    expect(validSnapshot({ ...state, pos: [NaN, 0, 0] })).toBe(false);
    expect(validSnapshot({ ...state, ownerVersion: -1 })).toBe(false);
  });
  it("allows settled rack checkpoints and rejects conflicting holds or malformed slots", () => {
    expect(validSnapshot({ ...state, rackSlot: 0 })).toBe(true);
    expect(validSnapshot({ ...state, held: true, rackSlot: 0 })).toBe(false);
    for (const rackSlot of [-1, 1.5, "0"])
      expect(validSnapshot({ ...state, rackSlot })).toBe(false);
  });
});

it("rebases an in-flight shot once on live pickup and discards loose rounds", () => {
  const snapshot = {
    lastFire: 3601,
    ammo: 4,
    spent: 0,
    chamber: 2,
    swingAt: 3600,
    swingPhase: "single",
    seated: false,
  };
  const claimed = transferGunData(snapshot, -3600000);
  expect(claimed).toEqual({ lastFire: 1, ammo: 4, spent: 0, chamber: 2 });
  expect(snapshot.lastFire).toBe(3601);
});
