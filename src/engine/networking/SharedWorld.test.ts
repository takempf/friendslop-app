import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { SharedWorld } from "./SharedWorld";
import type { OwnedSnapshot } from "@/gameplay/equipment/replication";
const snapshot: OwnedSnapshot = {
  ownerId: 10,
  ownerVersion: 1,
  sequence: 1,
  pos: [4, 0.12, -5],
  rot: [0, 0, 0, 1],
  vel: [0, 0, 0],
  angvel: [0, 0, 0],
};
function pair() {
  const a = new Y.Doc(),
    b = new Y.Doc();
  return {
    a,
    b,
    wa: new SharedWorld(a),
    wb: new SharedWorld(b),
    exchange() {
      const ua = Y.encodeStateAsUpdate(a),
        ub = Y.encodeStateAsUpdate(b);
      Y.applyUpdate(a, ub);
      Y.applyUpdate(b, ua);
    },
  };
}
describe("durable multiplayer state", () => {
  it("restores a sleeping basketball and trial result for a late joiner", () => {
    const p = pair();
    p.wa.checkpoint(2, snapshot);
    p.wa.setRecord("firing-range:v1", 10, { score: 42, name: "A" });
    Y.applyUpdate(p.b, Y.encodeStateAsUpdate(p.a));
    expect(p.wb.getEntities().get(2)).toEqual(snapshot);
    expect(p.wb.records("firing-range:v1").get(10)?.score).toBe(42);
  });
  it("converges concurrent claims independently of Yjs map conflict ordering", () => {
    const p = pair();
    p.wa.checkpoint(2, snapshot);
    p.wb.checkpoint(2, { ...snapshot, ownerId: 20 });
    p.exchange();
    expect(p.wa.getEntities().get(2)?.ownerId).toBe(20);
    expect(p.wb.getEntities()).toEqual(p.wa.getEntities());
    p.wa.checkpoint(2, { ...snapshot, ownerVersion: 2 });
    p.exchange();
    expect(p.wb.getEntities().get(2)?.ownerId).toBe(10);
  });
  it("isolates score resets and excludes old-round writes arriving afterward", () => {
    const p = pair();
    p.wa.setRecord("basketball", 10, { points: 8 });
    p.wa.setRecord("firing-range:v1", 10, { score: 30 });
    p.exchange();
    p.wa.reset("firing-range:v1");
    p.wb.setRecord("firing-range:v1", 20, { score: 20 });
    p.exchange();
    expect(p.wa.records("firing-range:v1").size).toBe(0);
    expect(p.wb.records("firing-range:v1").size).toBe(0);
    expect(p.wb.records("basketball").get(10)?.points).toBe(8);
  });
  it("converges concurrent resets and concurrent player records", () => {
    const p = pair();
    p.wa.reset("firing-range:v1");
    p.wb.reset("firing-range:v1");
    p.exchange();
    expect(p.wa.epoch("firing-range:v1")).toBe(p.wb.epoch("firing-range:v1"));
    p.wa.setRecord("firing-range:v1", 10, { score: 2 });
    p.wb.setRecord("firing-range:v1", 20, { score: 3 });
    p.exchange();
    expect(p.wa.records("firing-range:v1").size).toBe(2);
    expect(p.wa.records("firing-range:v1")).toEqual(
      p.wb.records("firing-range:v1"),
    );
  });
});
