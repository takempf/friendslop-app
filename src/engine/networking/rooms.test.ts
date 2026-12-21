import { it, expect } from "vitest";
import * as Y from "yjs";
import { Simulation } from "@/engine/simulation/Simulation";
import { basketballRules, shotCredit } from "@/games/basketball/scoring";
import {
  recoverSnapshot,
  type OwnedSnapshot,
} from "@/gameplay/equipment/replication";
import { HOOPS } from "@/constants/basketball";
import { SharedWorld } from "./SharedWorld";

function peer(id: number) {
  const doc = new Y.Doc(),
    room = new SharedWorld(doc),
    simulation = new Simulation();
  simulation.install(basketballRules);
  const entity = simulation.spawn(0, "basketball");
  return { id, doc, room, simulation, entity };
}
// The real document handles durable merges. In-flight packets use seeded
// transit times. Reconnection exchanges a state vector and the missing delta.
function run(count: number, adverse: boolean) {
  let seed = 1789;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const peers = Array.from({ length: count }, (_, i) => peer(i + 1));
  const [first, second] = peers;
  const rim = HOOPS[1].rim;
  const base: OwnedSnapshot = {
    ownerId: 1,
    ownerVersion: 1,
    sequence: 1,
    pos: [rim.x, rim.y + 0.1, rim.z],
    rot: [0, 0, 0, 1],
    vel: [1, 0, 0],
    angvel: [5, 0, 0],
  };
  first.room.checkpoint(0, base);
  second.room.checkpoint(0, { ...base, ownerId: 2 });
  const pending: {
    due: number;
    from: number;
    to: number;
    deliver: () => void;
  }[] = [];
  let worst = 0,
    maximum = 0,
    bytes = 0,
    convergence = -1;
  const connected = (id: number, t: number) =>
    !adverse ||
    ((count === 2 || id !== count || t >= 1400) &&
      (id !== 2 || t < 600 || t >= 1200));
  const inject = (
    t: number,
    from: number,
    to: number,
    deliver: () => void,
    extra = 0,
  ) => {
    if (!connected(from, t) || !connected(to, t)) return;
    pending.push({
      due: t + (adverse ? 30 + random() * 40 : 0) + extra,
      from,
      to,
      deliver,
    });
  };
  for (let t = 0; t <= 2600; t += 10) {
    if (t === 400) first.room.reset("scores");
    if (t === 700) second.room.award("initial", "old", 2, 2);
    if (t === 800) {
      const s = recoverSnapshot(
        {
          ...base,
          ownerId: 2,
          gameData: shotCredit(0, 2, 1, first.room.epoch("scores"), [0, 0], 10),
        },
        1,
      );
      first.room.checkpoint(0, s);
      expect(first.simulation.accept(0, s, 1)).toBe(true);
      first.entity.position = { x: rim.x, y: rim.y - 0.1, z: rim.z };
      first.simulation.step(first.room);
      first.simulation.step(first.room);
      expect(first.room.scores().get(2)).toBe(3);
    }
    if (t % 50 === 0 && t < 2000) {
      const from = t < 800 ? 2 : 1;
      const motion = {
        ...base,
        ownerId: from,
        ownerVersion: t < 800 ? 1 : 2,
        sequence: t + 2,
        pos: [t / 1000, 3, 0] as [number, number, number],
      };
      bytes += JSON.stringify(motion).length;
      for (const p of peers) {
        if (p.id === from || (adverse && random() < 0.02)) continue;
        const deliver = () => {
          const previous = p.entity.position.x;
          if (p.simulation.accept(0, motion, p.id))
            worst = Math.max(worst, Math.abs(motion.pos[0] - previous));
        };
        inject(t, from, p.id, deliver);
        if (adverse && random() < 0.25) inject(t, from, p.id, deliver, 110);
      }
    }
    if (t % 100 === 0)
      for (const a of peers)
        for (const b of peers) {
          if (a === b || !connected(a.id, t) || !connected(b.id, t)) continue;
          const delta = Y.encodeStateAsUpdate(
            a.doc,
            Y.encodeStateVector(b.doc),
          );
          inject(t, a.id, b.id, () => {
            Y.applyUpdate(b.doc, delta);
            const s = b.room.getEntities().get(0);
            if (s) b.simulation.accept(0, s, b.id);
          });
        }
    maximum = Math.max(maximum, pending.length);
    for (let i = pending.length - 1; i >= 0; i--) {
      const packet = pending[i];
      if (packet.due > t) continue;
      pending.splice(i, 1);
      if (connected(packet.from, t) && connected(packet.to, t))
        packet.deliver();
    }
    const recovered = adverse ? (count > 2 ? 1400 : 1200) : 800;
    if (
      t >= recovered &&
      convergence < 0 &&
      peers.every(
        (p) =>
          p.room.scores().get(2) === 3 &&
          p.entity.authority?.ownerId === 1 &&
          p.room.getEntities().get(0)?.ownerId === 1,
      )
    )
      convergence = t - recovered;
  }
  for (const p of peers) {
    expect(p.room.scores()).toEqual(new Map([[2, 3]]));
    expect(p.entity.authority?.ownerId).toBe(1);
    expect(p.room.epoch("scores")).toBe(first.room.epoch("scores"));
    p.simulation.dispose();
    p.doc.destroy();
  }
  expect(maximum).toBeLessThanOrEqual(count * (count - 1) + 5 * count);
  expect(convergence).toBeGreaterThanOrEqual(0);
  expect(convergence).toBeLessThanOrEqual(200);
  return {
    count,
    adverse,
    convergenceMs: convergence,
    maximumInFlight: maximum,
    worstStepM: worst,
    motionPayloadBytesPerSecond: bytes / 2,
  };
}
it.each([2, 4, 8])(
  "converges %i peers through contention, loss and late join",
  (count) => {
    for (const adverse of [false, true]) {
      const result = run(count, adverse);
      if (import.meta.env.VITE_ROOM_REPORT) console.log(JSON.stringify(result));
    }
  },
);
