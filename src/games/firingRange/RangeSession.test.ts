import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Vector3 } from "three";
import { SharedWorld } from "@/sync/SharedWorld";
import { LANES, RANGE, TARGETS } from "@/constants/range";
import { REPAIR_SECONDS } from "@/level/plates";
import { RangeSession } from "./RangeSession";
import { RANGE_SCOPE, type Trial } from "./trials";
const bay = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 2),
  downrange = new Vector3(0, 0, -1);
function setup(id = 1, doc = new Y.Doc()) {
  const session = new RangeSession();
  const world = new SharedWorld(doc);
  session.attach(world, id, `Player ${id}`);
  session.setConnected([1, 2]);
  return { session, doc, world };
}
describe("shared firing trial lifecycle", () => {
  it("shares practice damage and starts the repair timer on the fourth hit", () => {
    const { session: s, doc } = setup();
    const white = bay.clone().add(new Vector3(0.25, 0, 0));
    expect(s.shoot(bay, downrange, 4, 1, "falcon9")).toBeNull();
    expect(s.shoot(white, downrange, 100, 2, "falcon9")?.index).toBe(0);
    expect(s.lastHitBroke).toBe(false);
    const peer = setup(2, doc).session;
    expect(peer.target(0, 2 + REPAIR_SECONDS)).toMatchObject({
      visible: true,
      damage: 1,
    });
    peer.shoot(white, downrange, 100, 15, "falcon9");
    s.shoot(white, downrange, 100, 16, "falcon9");
    expect(peer.target(0, 16)).toMatchObject({ visible: true, damage: 3 });
    expect(peer.target(1, 16).damage).toBe(0);
    peer.shoot(white, downrange, 100, 17, "falcon9");
    expect(peer.lastHitBroke).toBe(true);
    expect(s.shoot(bay, downrange, 100, 18, "falcon9")).toBeNull();
    expect(s.target(0, 17 + REPAIR_SECONDS - 0.01).visible).toBe(false);
    expect(peer.target(0, 17 + REPAIR_SECONDS)).toMatchObject({
      visible: true,
      damage: 0,
    });
  });
  it.each(["practice", "trial"])(
    "caps bullseye damage at zero HP and credits one break in %s",
    (mode) => {
      const { session: s, doc } = setup();
      const peer = setup(2, doc).session;
      if (mode === "trial") s.start("falcon9", "bronze", 0, bay);
      const white = bay.clone().add(new Vector3(0.25, 0, 0));
      s.shoot(bay, downrange, 100, 4, "falcon9");
      expect(s.target(0, 4)).toMatchObject({ damage: 2, visible: true });
      expect(s.lastHitBroke).toBe(false);
      s.shoot(white, downrange, 100, 5, "falcon9");
      expect(s.target(0, 5).damage).toBe(3);
      s.shoot(bay, downrange, 100, 6, "falcon9");
      expect(s.lastHitBroke).toBe(true);
      peer.update(6, bay, undefined);
      expect(peer.target(0, 6)).toMatchObject({ damage: 4, visible: false });
      if (mode === "trial")
        expect(s.mine).toMatchObject({ hits: 3, shots: 3, destroyed: 1 });
    },
  );
  it("clears partial damage and shattered practice targets for the next run", () => {
    const { session: s, doc } = setup();
    const peer = setup(2, doc).session;
    s.shoot(bay, downrange, 100, 13, "falcon9");
    peer.shoot(
      new Vector3().copy(TARGETS[5]).add(new Vector3(0, 0, 1)),
      downrange,
      5,
      14,
      "falcon9",
    );
    peer.explode(peer.target(5, 15).point, 15, undefined);
    expect(s.target(5, 16).visible).toBe(false);
    s.start("falcon9", "bronze", 16, bay);
    s.update(20, bay, "falcon9");
    expect(s.target(0, 20).damage).toBe(0);
    expect(s.target(5, 20).visible).toBe(true);
    for (let i = 0; i < 2; i++) s.shoot(bay, downrange, 100, 20 + i, "falcon9");
    peer.update(26, bay, undefined);
    expect(peer.target(0, 26).visible).toBe(false);
    expect(s.target(0, 26).visible).toBe(false);
    s.update(27, bay, undefined);
    peer.update(27, bay, undefined);
    expect(peer.target(0, 27).visible).toBe(true);
    expect(peer.target(5, 27).visible).toBe(true);
    expect(s.mine?.status).toBe("aborted");
  });
  it("replicates local impact coordinates and the moving face pose across a clock offset", () => {
    const owner = setup(),
      guest = setup(2);
    const range = owner.session;
    const time = 3.19;
    range.start("falcon9", "gold", 0, bay);
    const face = range.target(0, time);
    const origin = face.point
      .clone()
      .add(
        new Vector3(0.35, -0.19, 0).applyAxisAngle(
          new Vector3(0, 1, 0),
          face.angle,
        ),
      );
    origin.z += 5;
    range.shoot(origin, downrange, 10, time, "falcon9");
    guest.world.clock.observe(1, time * 1000, (time + 2) * 1000);
    Y.applyUpdate(guest.doc, Y.encodeStateAsUpdate(owner.doc));
    const now = time + 2.15;
    guest.session.update(now, bay, undefined);
    const hit = guest.session.impact(0, now);
    expect(hit.contact?.x).toBeCloseTo(0.35);
    expect(hit.contact?.y).toBeCloseTo(-0.19);
    expect(hit.angle).toBeCloseTo(face.angle);
    expect(hit.point.distanceTo(face.point)).toBeLessThan(1e-6);
    expect(hit.velocity.length()).toBeGreaterThan(0);
    expect(hit.spin).toBeGreaterThan(0);
  });
  it("restores a late spectator's targets when the trial owner disconnects", () => {
    const owner = setup(),
      guest = setup(2);
    owner.session.start("dragon", "bronze", 0, bay);
    owner.session.launchMine("charge", 4);
    owner.session.explode(
      owner.session.target(0, 5).point,
      5,
      owner.session.mine!.id,
      "charge",
    );
    Y.applyUpdate(guest.doc, Y.encodeStateAsUpdate(owner.doc));
    const s = guest.session;
    s.update(7, bay, undefined);
    expect(s.target(0, 7).visible).toBe(false);
    s.setConnected([]);
    s.update(8, bay, undefined);
    expect(s.winner).toBeUndefined();
    expect(s.target(0, 8).visible).toBe(true);
    s.start("falcon9", "silver", 9, bay);
    expect(s.winner?.owner).toBe(2);
    expect(s.target(0, 12)).toMatchObject({ visible: true, damage: 0 });
  });
  it("allows a full Gold clear from the three booths before the deadline", () => {
    const { session: s } = setup();
    s.start("falcon9", "gold", 0, bay);
    const deadline = s.mine!.end;
    let now = 4;
    for (const [lane, x] of LANES.entries()) {
      const eye = new Vector3(x, 1.83, RANGE.firingLine + 1.4);
      for (const index of [lane, lane + LANES.length]) {
        for (let count = 0; count < 2; count++) {
          while (now < deadline && Math.cos(s.target(index, now).angle) < 0.95)
            now += 0.05;
          expect(now).toBeLessThan(deadline);
          s.update(now, eye, "falcon9");
          const aim = s.target(index, now).point.sub(eye).normalize();
          expect(s.shoot(eye, aim, 100, now, "falcon9")?.index).toBe(index);
          now += 0.24;
        }
      }
      now += 2.5; // Change booths and reload.
    }
    s.update(now, bay, "falcon9");
    expect(s.mine).toMatchObject({
      status: "passed",
      destroyed: 6,
      score: 240,
      shots: 12,
    });
  });
  it("can clear all six faces and restores them after the last shatters", () => {
    const { session: s } = setup();
    s.start("falcon9", "bronze", 0, bay);
    for (const i of TARGETS.keys()) {
      const point = s.target(i, 4).point;
      const eye = new Vector3(point.x, 1.83, RANGE.firingLine + 1.4);
      for (let j = 0; j < 2; j++) {
        const now = 4 + i + j / 5;
        expect(
          s.shoot(eye, point.clone().sub(eye).normalize(), 100, now, "falcon9")
            ?.index,
        ).toBe(i);
      }
    }
    expect(s.mine).toMatchObject({ score: 240, destroyed: 6, hits: 12 });
    expect(s.target(5, 10).visible).toBe(false);
    s.shoot(bay, downrange, 100, 10.2, "falcon9");
    expect(s.mine?.shots).toBe(12);
    s.update(12, bay, "falcon9");
    expect(s.mine?.status).toBe("passed");
    for (const i of TARGETS.keys()) expect(s.target(i, 12).visible).toBe(true);
  });
  it("finishes, reports the result, then starts a fresh trial with another weapon", () => {
    const { session: s } = setup();
    s.start("falcon9", "bronze", 0, bay);
    s.update(4, bay, "falcon9");
    s.shoot(bay, downrange, 100, 4, "falcon9");
    expect(s.mine?.score).toBe(20);
    s.update(44, bay, "falcon9");
    expect(s.mine?.status).toBe("failed");
    s.start("cmp150", "silver", 45, bay);
    expect(s.mine?.weapon).toBe("cmp150");
    expect(s.mine?.score).toBe(0);
    expect(s.resetWeapon).toBe(2);
  });
  it("aborts on dropping or leaving the bay, while allowing an armed Dragon throw", () => {
    const { session: s } = setup();
    s.start("dragon", "bronze", 0, bay);
    s.update(4, bay, undefined, true);
    expect(s.mine?.status).toBe("active");
    s.update(5, bay, undefined);
    expect(s.mine?.status).toBe("aborted");
    s.start("dragon", "bronze", 6, bay);
    s.update(10, new Vector3(RANGE.x, 1.8, RANGE.firingLine - 2), "dragon");
    expect(s.mine?.status).toBe("aborted");
  });
  it("converges simultaneous network starts and makes spectators unable to score for the owner", () => {
    const a = setup(1),
      b = setup(2);
    a.session.start("falcon9", "bronze", 0, bay);
    b.session.start("dragon", "bronze", 0, bay);
    const ua = Y.encodeStateAsUpdate(a.doc),
      ub = Y.encodeStateAsUpdate(b.doc);
    Y.applyUpdate(a.doc, ub);
    Y.applyUpdate(b.doc, ua);
    a.session.update(4, bay, "falcon9");
    b.session.update(4, bay, "dragon");
    expect(b.session.mine?.status).toBe("aborted");
    b.session.shoot(bay, downrange, 100, 4, "dragon");
    expect(b.session.world?.records<Trial>(RANGE_SCOPE).get(1)?.score).toBe(0);
    a.session.shoot(bay, downrange, 100, 4, "falcon9");
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    expect(b.session.world?.records<Trial>(RANGE_SCOPE).get(1)?.score).toBe(20);
  });
  it("rejects duplicate shots and launches, including delayed repeats", () => {
    const { session: s } = setup();
    s.start("dragon", "bronze", 0, bay);
    s.shoot(bay, downrange, 100, 4, "dragon", "shot-a");
    s.shoot(
      bay.clone().add(new Vector3(0.25, 0, 0)),
      downrange,
      100,
      4.1,
      "dragon",
      "shot-b",
    );
    s.shoot(bay, downrange, 100, 4, "dragon", "shot-a");
    expect(s.mine).toMatchObject({
      shots: 2,
      hits: 2,
      score: 25,
      damage: [3, 0, 0, 0, 0, 0],
    });
    s.launchMine("mine", 5);
    s.launchMine("mine", 5);
    s.explode(new Vector3().copy(TARGETS[0]), 6, s.mine!.id, "mine");
    s.launchMine("mine", 5);
    s.explode(new Vector3().copy(TARGETS[0]), 8, s.mine!.id, "mine");
    expect(s.mine).toMatchObject({
      shots: 3,
      hits: 3,
      score: 35,
      destroyed: 1,
      pendingMines: [],
    });
    expect(s.effectSequence).toBe(1);
  });
  it("counts a mine once and allows time to recover the Dragon after detonation", () => {
    const { session: s } = setup();
    s.start("dragon", "bronze", 0, bay);
    s.update(4, bay, "dragon");
    s.launchMine("mine-1", 4);
    s.explode(new Vector3().copy(TARGETS[0]), 5, s.mine!.id, "mine-1");
    expect(s.mine?.shots).toBe(1);
    expect(s.mine?.hits).toBe(1);
    expect(s.mine?.destroyed).toBe(1);
    s.explode(new Vector3().copy(TARGETS[0]), 7, s.mine!.id, "mine-1");
    expect(s.mine?.hits).toBe(1);
    s.update(8, bay, undefined);
    expect(s.mine?.status).toBe("active");
    s.update(16, bay, undefined);
    expect(s.mine?.status).toBe("aborted");
  });
  it("restores a trial for late joiners and ignores a previous trial's delayed explosion", () => {
    const a = setup();
    a.session.start("dragon", "bronze", 0, bay);
    const oldId = a.session.mine!.id;
    a.session.update(44, bay, "dragon");
    a.session.start("dragon", "bronze", 45, bay);
    a.session.update(49, bay, "dragon");
    a.session.explode(new Vector3().copy(TARGETS[0]), 49, oldId);
    expect(a.session.mine?.score).toBe(0);
    const b = setup(2);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    b.session.update(49, bay, undefined);
    expect(b.session.winner?.id).toBe(a.session.mine?.id);
  });
});
