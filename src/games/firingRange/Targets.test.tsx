// @vitest-environment happy-dom
import { RANGE, TARGET_RADIUS, TARGETS } from "@/constants/range";
import { extend } from "@react-three/fiber";
import { useEffect } from "react";
import {
  BoxGeometry,
  Color,
  Matrix4,
  InstancedMesh,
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
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
});

it("renders debris once per break, keeps the carrier, and restores the face after practice and a trial", async () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const eye = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 1.4),
    downrange = new Vector3(0, 0, -1);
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
  const face = scene.getObjectByName("range:targets") as InstancedMesh;
  const meter = scene.getObjectByName("range:meters") as InstancedMesh;
  const clamps = scene.getObjectByName("range:clamps") as InstancedMesh;
  const chips = scene.getObjectByName("range:chips") as InstancedMesh;
  const matrix = new Matrix4();
  const color = new Color();
  function meterWidth() {
    meter.getMatrixAt(0, matrix);
    return new Vector3().setFromMatrixScale(matrix).x;
  }
  face.geometry.computeBoundingBox();
  const size = face.geometry.boundingBox!.getSize(new Vector3());
  expect(size.x).toBeCloseTo(TARGET_RADIUS * 2, 5);
  expect(size.y).toBeCloseTo(size.x, 5);
  let now = 100;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now * 1000);
  onTestFinished(() => {
    clock.mockRestore();
    doc.destroy();
  });
  advance(0);
  expect(face.count).toBe(TARGETS.length);
  const version = face.instanceMatrix.version;
  advance(0.01);
  expect(face.instanceMatrix.version).toBe(version);
  range.shoot(eye, downrange, 100, now, "falcon9");
  advance(0.02);
  advance(0.04);
  expect(face.count).toBe(TARGETS.length - 1);
  face.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeCloseTo(TARGETS[1].x);
  expect(clamps.count).toBe(TARGETS.length);
  meter.getColorAt(0, color);
  expect(color.getHex()).toBe(0xff4320);
  expect(chips.count).toBeGreaterThan(0);
  expect(sound).toHaveBeenCalledOnce();
  now += REPAIR_SECONDS;
  advance(0.06);
  expect(face.count).toBe(TARGETS.length);
  range.start("falcon9", "bronze", now, eye);
  advance(0.08);
  expect(face.count).toBe(0);
  meter.getColorAt(0, color);
  expect(color.getHex()).toBe(0xffb134);
  expect(sound).toHaveBeenCalledOnce();
  now += 3;
  advance(0.1);
  expect(face.count).toBe(TARGETS.length);
  for (let i = 1; i <= 4; i++) {
    now += 0.3;
    range.shoot(eye, downrange, 100, now, "falcon9");
    advance(0.1 + i * 0.02);
    if (i < 4) expect(meterWidth()).toBeCloseTo(1 - i / 4);
  }
  expect(sound).toHaveBeenCalledTimes(2);
  expect(face.count).toBe(TARGETS.length - 1);
  now += REPAIR_SECONDS;
  advance(0.2);
  expect(face.count).toBe(TARGETS.length - 1);
  now = range.mine!.end;
  range.update(now, eye, "falcon9");
  advance(0.22);
  expect(face.count).toBe(TARGETS.length);
  expect(meterWidth()).toBe(1);
  expect(range.mine?.status).toBe("failed");
  meter.getColorAt(0, color);
  expect(color.getHex()).toBe(0x72ffdf);

  // In gold trials the meters rotate and travel with their faces.
  range.start("falcon9", "gold", now, eye);
  now += 3.5;
  advance(0.24);
  const target = range.target(0, now);
  expect(target.angle).toBeGreaterThan(0);
  face.getMatrixAt(0, matrix);
  expect(
    new Vector3().setFromMatrixPosition(matrix).distanceTo(target.point),
  ).toBeLessThan(1e-5);
  expect(matrix.elements[8]).toBeCloseTo(Math.sin(target.angle));
  const offset = new Vector3(0, 0.856, 0.094).applyMatrix4(matrix);
  meter.getMatrixAt(0, matrix);
  expect(
    new Vector3().setFromMatrixPosition(matrix).distanceTo(offset),
  ).toBeLessThan(1e-5);
});
