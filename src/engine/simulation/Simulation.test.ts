import { expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Simulation } from "./Simulation";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { COURT, HOOPS } from "@/constants/basketball";
import { basketballRules, shotCredit } from "@/games/basketball/scoring";
import {
  recoverSnapshot,
  type OwnedSnapshot,
} from "@/gameplay/equipment/replication";
const rim = HOOPS[1].rim;
const shot: OwnedSnapshot = {
  ownerId: 2,
  ownerVersion: 1,
  sequence: 1,
  held: false,
  pos: [rim.x - 0.25, rim.y + 0.1, rim.z],
  rot: [0, 0, 0, 1],
  vel: [0, -6, 0],
  angvel: [14, 2, -3],
  gameData: shotCredit(0, 2, 1, "initial", [0, 0], 10),
};
function session() {
  const doc = new Y.Doc(),
    room = new SharedWorld(doc),
    sim = new Simulation();
  sim.install(basketballRules);
  const ball = sim.spawn(0, "basketball");
  return { doc, room, sim, ball };
}
it("scores the downward segment once for the original shooter through takeover and reset", () => {
  const a = session(),
    b = session();
  a.room.checkpoint(0, shot);
  b.room.checkpoint(0, { ...shot, ownerId: 1 });
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
  const won = b.room.getEntities().get(0)!;
  expect(won.ownerId).toBe(2);
  b.sim.accept(0, won, 1);
  b.ball.position = { x: rim.x + 0.25, y: rim.y - 0.1, z: rim.z };
  b.sim.step(b.room);
  expect(b.room.scores().size).toBe(0);
  const recovery = recoverSnapshot(won, 1);
  const flash = vi.fn();
  b.room.listen("basket", flash);
  expect(recovery.angvel).toEqual([14, 2, -3]);
  expect(recovery.vel).toEqual(shot.vel);
  expect(recoverSnapshot({ ...won, held: true }, 1).angvel).toEqual([0, 0, 0]);
  expect(b.sim.accept(0, recovery, 1)).toBe(true);
  b.ball.position = { x: rim.x + 0.25, y: rim.y - 0.1, z: rim.z };
  b.sim.step(b.room);
  b.sim.step(b.room);
  expect(flash).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ shooter: 2, colorIndex: 10 }),
    true,
  );
  b.room.checkpoint(0, recovery);
  a.room.award("initial", "0:2:1", 2, 3);
  Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
  for (const p of [a, b]) {
    expect(p.room.scores()).toEqual(new Map([[2, 3]]));
    expect(p.room.getEntities().get(0)?.ownerId).toBe(1);
  }
  expect(b.sim.accept(0, { ...shot, sequence: 999 }, 1)).toBe(false);
  a.room.reset("scores");
  b.room.award("initial", "late", 2, 2);
  Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));
  expect(a.room.scores().size).toBe(0);
});
it.each(HOOPS)(
  "credits the actual basket at end $end and flashes only that end",
  ({ end, rim }) => {
    const { sim, ball, room } = session();
    const flash = vi.fn();
    room.listen("basket", flash);
    for (const version of [1, 2]) {
      const releaseX = version === 1 ? rim.x : 2 * COURT.x - rim.x;
      sim.accept(
        0,
        {
          ...shot,
          sequence: version,
          pos: [rim.x, rim.y + 0.1, rim.z],
          gameData: shotCredit(0, 2, version, "initial", [releaseX, rim.z], 0),
        },
        2,
      );
      ball.position = { x: rim.x, y: rim.y - 0.1, z: rim.z };
      sim.step(room);
      sim.step(room);
      expect(room.scores().get(2)).toBe(version === 1 ? 2 : 5);
      expect(flash).toHaveBeenCalledTimes(version);
      expect(flash).toHaveBeenLastCalledWith(
        expect.objectContaining({
          end,
          shooter: 2,
          points: version === 1 ? 2 : 3,
        }),
        true,
      );
    }
  },
);

it("rejects rim misses, upward or held crossings and resets out of bounds", () => {
  const { sim, ball, room } = session();
  sim.accept(0, shot, 2);
  ball.previous = { x: rim.x + 1, y: rim.y + 0.1, z: rim.z };
  ball.position = { x: rim.x, y: rim.y - 0.1, z: rim.z };
  sim.step(room);
  ball.previous = ball.position;
  ball.position = { x: rim.x, y: rim.y + 0.1, z: rim.z };
  sim.step(room);
  ball.held = true;
  ball.previous = ball.position;
  ball.position = { x: rim.x, y: rim.y - 0.1, z: rim.z };
  sim.step(room);
  expect(room.scores().size).toBe(0);
  ball.held = false;
  ball.position = { x: 0, y: -1, z: 0 };
  sim.step(room);
  expect(ball.respawn).toBe(true);
  expect(ball.data).toBeUndefined();
});
it("tears down a module and rejects packets from a retired generation", () => {
  const { sim, room } = session();
  const step = vi.fn();
  const stop = sim.install({ kind: "sample", step });
  const e = sim.spawn(41, "sample");
  sim.accept(41, shot, 2);
  sim.step(room);
  stop();
  sim.despawn(e);
  sim.install({ kind: "sample", step });
  sim.spawn(41, "sample");
  expect(sim.accept(41, shot, 2)).toBe(false);
  expect(sim.accept(41, { ...shot, generation: 1 }, 2)).toBe(true);
  sim.step(room);
  expect(step).toHaveBeenCalledTimes(2);
  sim.dispose();
  expect(sim.get(41)).toBeUndefined();
});
it("keeps trial subscribers idle during ephemeral effects and isolates late joins", () => {
  const a = session(),
    b = session(),
    refresh = vi.fn(),
    effect = vi.fn();
  const stop = a.room.subscribe(refresh, "trial");
  a.room.listen("fx", effect);
  a.room.emit("fx", { id: "shot" });
  a.room.setRecord("other", 2, { ok: true });
  expect(effect).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
  a.room.setRecord("trial", 1, { score: 3 });
  stop();
  a.room.reset("trial");
  expect(refresh).toHaveBeenCalledOnce();
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
  expect(b.room.records("fx").size).toBe(0);
});
