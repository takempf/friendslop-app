import { IMPACT_SCOPE } from "@/gameplay/impacts/events";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Vector3 } from "three";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { RANGE_MODES, RANGE, TARGETS } from "@/constants/range";
import { PLATE_SCOPE, REPAIR_SECONDS } from "@/world/summit/plates";
import { Simulation } from "@/engine/simulation/Simulation";
import { GUNS, LAB_GUNS } from "@/gameplay/equipment/equipment";
import { gunRules } from "./ballistics/projectiles";
import { RangeSession } from "./RangeSession";
import { RANGE_SCOPE, type Trial } from "./trials/trials";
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
    const white = bay.clone().add(new Vector3(0.5, 0, 0));
    expect(s.shoot(bay, downrange, 4, 1, "falcon9")).toBeNull();
    expect(s.shoot(white, downrange, 100, 2, "falcon9")?.index).toBe(0);
    expect(s.target(0, 2).visible).toBe(true);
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
    expect(peer.target(0, 17).visible).toBe(false);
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
      if (mode === "trial") s.start("falcon9", 0, 0, bay);
      const white = bay.clone().add(new Vector3(0.5, 0, 0));
      s.shoot(
        bay.clone().add(new Vector3(0.25, 0, 0)),
        downrange,
        100,
        4,
        "falcon9",
      );
      expect(s.target(0, 4)).toMatchObject({ damage: 2, visible: true });
      s.shoot(white, downrange, 100, 5, "falcon9");
      expect(s.target(0, 5).damage).toBe(3);
      s.shoot(bay, downrange, 100, 6, "falcon9");
      expect(s.target(0, 6).visible).toBe(false);
      peer.update(6, bay, undefined);
      expect(peer.target(0, 6)).toMatchObject({ damage: 4, visible: false });
      if (mode === "trial")
        expect(s.mine).toMatchObject({ hits: 3, shots: 3, destroyed: 1 });
    },
  );
  it("keeps practice damage separate from challenges", () => {
    const { session: s, doc } = setup();
    const peer = setup(2, doc).session;
    s.shoot(
      bay.clone().add(new Vector3(0.25, 0, 0)),
      downrange,
      100,
      13,
      "falcon9",
    );
    peer.shoot(
      new Vector3().copy(TARGETS[5]).add(new Vector3(0, 0, 1)),
      downrange,
      5,
      14,
      "falcon9",
    );
    peer.explode(peer.target(5, 15).point, 15, undefined);
    expect(s.target(5, 16).visible).toBe(false);
    s.start("falcon9", 0, 16, bay);
    s.update(20, bay, "falcon9");
    expect(s.target(0, 20).damage).toBe(0);
    expect(s.target(5, 20).visible).toBe(false);
    s.shoot(bay, downrange, 100, 20, "falcon9");
    peer.update(26, bay, undefined);
    expect(peer.target(0, 26).visible).toBe(false);
    expect(s.target(0, 26).visible).toBe(false);
    s.update(27, bay, undefined);
    peer.update(27, bay, undefined);
    expect(peer.target(0, 27)).toMatchObject({ visible: true, damage: 2 });
    expect(peer.target(5, 27).visible).toBe(true);
    expect(s.mine?.status).toBe("aborted");
  });
  it("replicates local impact coordinates and the moving face pose across a clock offset", () => {
    const owner = setup(),
      guest = setup(2);
    const range = owner.session;
    const time = 3.19;
    range.start("falcon9", 2, 0, bay);
    const face = range.target(2, time);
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
    const hit = guest.session.impact(2, now);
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
    owner.session.start("dragon", 0, 0, bay);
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
    expect(s.lane).toBeUndefined();
    expect(s.target(0, 8).visible).toBe(true);
    s.start("falcon9", 1, 9, bay);
    expect(s.lane?.owner).toBe(2);
    expect(s.target(0, 12)).toMatchObject({ visible: true, damage: 0 });
  });
  it.each(
    RANGE_MODES.map(({ name, targets }, mode) => ({
      name,
      mode,
      total: targets.length,
    })),
  )(
    "clears all $total $name targets from the center and restores practice after the shatter",
    ({ mode, total }) => {
      const { session: s, doc } = setup();
      const eye = new Vector3(RANGE.x, 1.83, RANGE.firingLine + 1.4);
      s.start("falcon9", mode, 0, eye);
      let now = 4;
      for (let index = 0; index < total; index++) {
        s.update(now, eye, "falcon9");
        const aim = s.target(index, now).point.sub(eye).normalize();
        expect(s.shoot(eye, aim, 100, now, "falcon9")?.index).toBe(index);
        expect(s.target(index, now).visible).toBe(false);
        now += 0.25;
      }
      const elapsed = now - 3.25;
      const guest = setup(2, doc).session;
      guest.update(now, eye, undefined);
      expect(guest.lane).toMatchObject({
        status: "passed",
        destroyed: total,
        score: total * 20,
        shots: total,
        elapsed,
      });
      s.shoot(bay, downrange, 100, now, "falcon9");
      expect(s.mine?.shots).toBe(total);
      s.update(now + 2, eye, "falcon9");
      for (const i of TARGETS.keys())
        expect(s.target(i, now + 2).visible).toBe(true);
      s.start("cmp150", mode, now + 3, eye);
      expect(s.mine?.bests[mode]).toBe(elapsed);
      expect(s.mine?.elapsed).toBeUndefined();
    },
  );
  it("reserves the entire range across modes and releases it on ending a run", () => {
    const { session: a, doc } = setup();
    const b = setup(2, doc).session;
    a.start("falcon9", 0, 0, bay);
    expect(b.start("dragon", 1, 1, bay)).toBe(false);
    expect(b.mine).toBeUndefined();
    expect(b.notice).toContain("Player 1");
    a.update(4.5, bay, "falcon9");
    b.update(4.5, bay, "dragon");
    expect(b.lane?.id).toBe(a.mine?.id);
    b.shoot(bay, downrange, 100, 4.5, "dragon");
    expect(a.mine?.hits).toBe(0);
    a.shoot(bay, downrange, 100, 4.6, "falcon9");
    b.update(5, bay, "dragon");
    expect(b.target(0, 5).damage).toBe(4);
    a.start("falcon9", 0, 6, bay);
    b.update(6, bay, "dragon");
    expect(b.target(0, 6)).toMatchObject({ visible: false, damage: 0 });
    a.stopTrial();
    expect(b.start("dragon", 2, 7, bay)).toBe(true);
    expect(b.run?.mode).toBe(2);
  });
  it("finishes, reports the result, then starts a fresh trial with another weapon", () => {
    const { session: s } = setup();
    s.start("falcon9", 0, 0, bay);
    s.update(4, bay, "falcon9");
    s.shoot(bay, downrange, 100, 4, "falcon9");
    expect(s.mine?.score).toBe(20);
    s.update(64, bay, "falcon9");
    expect(s.mine?.status).toBe("failed");
    s.start("cmp150", 1, 65, bay);
    expect(s.mine?.weapon).toBe("cmp150");
    expect(s.mine?.score).toBe(0);
    expect(s.resetWeapon).toBe(2);
  });
  it("aborts on dropping or leaving the bay, while allowing an armed Dragon throw", () => {
    const { session: s } = setup();
    s.start("dragon", 0, 0, bay);
    s.update(4, bay, undefined, true);
    expect(s.mine?.status).toBe("active");
    s.update(5, bay, undefined);
    expect(s.mine?.status).toBe("aborted");
    s.start("dragon", 0, 6, bay);
    s.update(10, new Vector3(RANGE.x, 1.8, RANGE.firingLine - 2), "dragon");
    expect(s.mine?.status).toBe("aborted");
  });
  it("converges simultaneous network starts and makes spectators unable to score for the owner", () => {
    const a = setup(1),
      b = setup(2);
    a.session.start("falcon9", 0, 0, bay);
    b.session.start("dragon", 0, 0, bay);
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
    s.start("dragon", 0, 0, bay);
    s.shoot(
      bay.clone().add(new Vector3(0.5, 0, 0)),
      downrange,
      100,
      4,
      "dragon",
      "shot-a",
    );
    s.shoot(
      bay.clone().add(new Vector3(0.25, 0, 0)),
      downrange,
      100,
      4.1,
      "dragon",
      "shot-b",
    );
    s.shoot(
      bay.clone().add(new Vector3(0.5, 0, 0)),
      downrange,
      100,
      4,
      "dragon",
      "shot-a",
    );
    expect(s.mine).toMatchObject({
      shots: 2,
      hits: 2,
      score: 6,
      damage: [3, ...Array(9).fill(0)],
    });
    s.launchMine("mine", 5);
    s.launchMine("mine", 5);
    s.explode(new Vector3().copy(TARGETS[0]), 6, s.mine!.id, "mine");
    s.launchMine("mine", 5);
    s.explode(new Vector3().copy(TARGETS[0]), 8, s.mine!.id, "mine");
    expect(s.mine).toMatchObject({
      shots: 3,
      hits: 3,
      score: 16,
      destroyed: 1,
      pendingMines: [],
    });
    expect(s.effectSequence).toBe(1);
  });
  it("counts a mine once and allows time to recover the Dragon after detonation", () => {
    const { session: s } = setup();
    s.start("dragon", 0, 0, bay);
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
    a.session.start("dragon", 0, 0, bay);
    const oldId = a.session.mine!.id;
    a.session.update(64, bay, "dragon");
    a.session.start("dragon", 0, 65, bay);
    a.session.update(69, bay, "dragon");
    a.session.explode(new Vector3().copy(TARGETS[0]), 69, oldId);
    expect(a.session.mine?.score).toBe(0);
    const b = setup(2);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    b.session.update(69, bay, undefined);
    expect(b.session.lane?.id).toBe(a.session.mine?.id);
  });
});

it("restores loose range stock and practice faces without touching held guns, live trials or the lab", () => {
  const { session, world } = setup();
  const sim = new Simulation();
  sim.install(gunRules(session));
  const guns = [...GUNS.slice(0, 3), LAB_GUNS[0]].map((gun) => {
    const entity = sim.spawn(gun.id, gun.kind);
    entity.authority = { ownerId: 1, version: 1, sequence: 1 };
    entity.local = true;
    return entity;
  });
  guns[1].held = true;
  session.shoot(bay, downrange, 100, 0, "falcon9");
  expect(session.target(0, 0).damage).toBe(4);
  session.start("dragon", 1, 1, bay);
  guns[2].data = {
    mine: true,
    trialId: session.mine!.id,
    armedAt: 5,
    expires: 12,
  };
  sim.step(world);
  expect(session.target(0, 2).damage).toBe(0);
  world.reset(PLATE_SCOPE);
  sim.step(world);
  expect(guns.map((g) => g.respawn)).toEqual([true, false, false, false]);
  expect(session.mine?.status).toBe("active");
  expect(session.target(0, 2).damage).toBe(0);
  sim.dispose();
});

it.each(["practice", "trial"])(
  "breaks a fresh B-36 bullseye and preserves ring scoring in %s",
  (mode) => {
    const { session, world, doc } = setup();
    const peer = setup(2, doc).session;
    const kinds: unknown[] = [];
    const stop = world.listen(IMPACT_SCOPE, (cue) => kinds.push(cue.kind));
    if (mode === "trial") session.start("b36", 0, 0, bay);
    for (const [index, target] of [0, 3, 4].entries()) {
      const now = 4 + index;
      session.update(now, bay, "b36");
      const origin = session
        .target(target, now)
        .point.clone()
        .add(new Vector3(index * 0.25, 0, 2));
      session.launch(
        "b36",
        "test" + index,
        origin,
        origin.clone().add(downrange),
        downrange,
        () => undefined,
      );
      session.advanceBullets(now + 0.01, () => undefined);
    }
    peer.update(6.1, bay, undefined);
    expect(peer.target(0, 5.1)).toMatchObject({ damage: 4, visible: false });
    expect(peer.target(3, 6.1)).toMatchObject({ damage: 4, visible: false });
    expect(peer.target(4, 6.1)).toMatchObject({ damage: 2, visible: true });
    expect(kinds).toEqual(["bullseye", "target", "target"]);
    if (mode === "trial")
      expect(session.mine).toMatchObject({
        weapon: "b36",
        shots: 3,
        hits: 3,
        destroyed: 2,
        score: 26,
      });
    stop();
    doc.destroy();
  },
);

it("does not reserve practice for a far-future trial before clock sync", () => {
  const owner = setup(1),
    guest = setup(2);
  owner.session.start("falcon9", 0, 3600, bay);
  Y.applyUpdate(guest.doc, Y.encodeStateAsUpdate(owner.doc));
  guest.session.update(4, bay, "falcon9");
  expect(guest.session.lane).toBeUndefined();
  guest.world.clock.observe(1, 3604000, 4000);
  guest.session.update(4.1, bay, "falcon9");
  expect(guest.session.lane?.owner).toBe(1);
  guest.session.setConnected([2]);
  guest.session.update(4.2, bay, "falcon9");
  expect(guest.session.shoot(bay, downrange, 100, 4.2, "falcon9")).toBeTruthy();
});

it("does not resurrect a reset lane when a bullet arrives before the next update", () => {
  const { session, world } = setup();
  session.start("falcon9", 0, 0, bay);
  session.update(4, bay, "falcon9");
  world.reset(RANGE_SCOPE);
  session.shoot(bay, downrange, 100, 4, "falcon9");
  expect(world.records(RANGE_SCOPE).size).toBe(0);
});

it("rejects a stale active record whose end would lock the lane for hours", () => {
  const { session, world } = setup();
  session.start("kestrel", 0, 0, bay);
  const broken = { ...session.mine!, owner: 2, end: 36000 };
  world.reset(RANGE_SCOPE);
  world.setRecord(RANGE_SCOPE, 2, broken);
  session.update(3600, bay, "kestrel");
  expect(session.lane).toBeUndefined();
});

it("never translates the shooter's own practice damage using a peer estimate", () => {
  const { session, world } = setup();
  session.shoot(bay, downrange, 100, 4, "falcon9");
  world.clock.observe(1, 4000, 3604000);
  expect(session.target(0, 4.1).visible).toBe(false);
  expect(session.target(0, 4 + REPAIR_SECONDS).visible).toBe(true);
});

it("releases the lane for a bullet that arrives just after its owner leaves", () => {
  const host = setup(),
    guest = setup(2, host.doc);
  host.session.start("falcon9", 0, 0, bay);
  guest.session.update(4, bay, "falcon9");
  expect(guest.session.lane?.owner).toBe(1);
  guest.session.setConnected([2]);
  expect(guest.session.shoot(bay, downrange, 100, 4, "falcon9")).toBeTruthy();
  expect(guest.session.target(0, 4).visible).toBe(false);
});

it.each([1, 58.5])(
  "does not reserve the lane for an inconsistent or future completion at %i s",
  (elapsed) => {
    const { session, world } = setup();
    session.start("kestrel", 0, 0, bay);
    const t = session.mine!;
    world.reset(RANGE_SCOPE);
    world.setRecord(RANGE_SCOPE, 2, {
      ...t,
      owner: 2,
      status: "passed",
      elapsed,
      bests: [elapsed, null, null],
      damage: t.damage.map(() => 4),
      destroyed: t.damage.length,
    });
    session.update(9, bay, "kestrel");
    expect(session.lane).toBeUndefined();
  },
);
