// @vitest-environment happy-dom
import { extend } from "@react-three/fiber";
import { useEffect } from "react";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { it, expect, vi, onTestFinished } from "vitest";
import * as Y from "yjs";
import { SharedWorld } from "@/sync/SharedWorld";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { REPAIR_SECONDS } from "@/level/plates";
import { Targets } from "./Targets";
import { FiringRangeProvider, useRangeSession } from "./FiringRangeProvider";
import type { RangeSession } from "./RangeSession";

const sound = vi.hoisted(() => vi.fn());
vi.mock("@/audio/AudioManager", () => ({
  audioManager: { playCeramicSound: sound },
}));
extend({
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
});

it("renders debris once per break, keeps the carrier, and restores the face after practice and a trial", async () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const eye = new Vector3(-8.6, 1.8, -22),
    west = new Vector3(-1, 0, 0);
  let range!: RangeSession;
  function Fixture() {
    const session = useRangeSession();
    useEffect(() => {
      range = session;
      session.attach(shared, 1, "Tester");
      session.setConnected([1]);
      return () => session.attach(null, 1, "Tester");
    }, [session]);
    return <Targets />;
  }
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(
    <FiringRangeProvider>
      <Fixture />
    </FiringRangeProvider>,
  );
  const face = scene.getObjectByName("range:target:0")!;
  const meter = scene.getObjectByName("range:meter:0")!;
  const chips = scene.children.find(
    (o): o is InstancedMesh => o instanceof InstancedMesh,
  )!;
  let now = 100;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now * 1000);
  onTestFinished(() => {
    clock.mockRestore();
    doc.destroy();
  });
  advance(0);
  expect(face.visible).toBe(true);
  range.shoot(eye, west, 100, now, "falcon9");
  advance(0.02);
  advance(0.04);
  expect(face.visible).toBe(false);
  expect(face.parent!.visible).toBe(true);
  expect(chips.count).toBeGreaterThan(0);
  expect(sound).toHaveBeenCalledOnce();
  now += REPAIR_SECONDS;
  advance(0.06);
  expect(face.visible).toBe(true);
  range.start("falcon9", "bronze", now, eye);
  advance(0.08);
  expect(face.visible).toBe(false);
  expect(sound).toHaveBeenCalledOnce();
  now += 3;
  advance(0.1);
  expect(face.visible).toBe(true);
  for (let i = 1; i <= 4; i++) {
    now += 0.3;
    range.shoot(eye, west, 100, now, "falcon9");
    advance(0.1 + i * 0.02);
    if (i < 4) expect(meter.scale.x).toBeCloseTo(1 - i / 4);
  }
  expect(sound).toHaveBeenCalledTimes(2);
  expect(face.visible).toBe(false);
  now += REPAIR_SECONDS;
  advance(0.2);
  expect(face.visible).toBe(false);
  now = range.mine!.end;
  range.update(now, eye, "falcon9");
  advance(0.22);
  expect(face.visible).toBe(true);
  expect(meter.scale.x).toBe(1);
  expect(range.mine?.status).toBe("failed");
});
