// @vitest-environment happy-dom
import { useEffect } from "react";
import { extend } from "@react-three/fiber";
import {
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from "three";
import { it, expect, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { SharedWorld } from "@/sync/SharedWorld";
import { EquipmentProvider, useEquipment } from "@/gameplay/EquipmentContext";
import { GUNS } from "@/gameplay/equipment";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { HeldAim } from "@/gameplay/HeldAim";
import { FiringRangeProvider, useRangeSession } from "./FiringRangeProvider";
import { useGunBehavior } from "./useGunBehavior";
import { RangeEffects } from "./RangeEffects";
import { impactSpray, type ImpactParticles } from "./ImpactParticles";
import { IMPACT_SCOPE, SHOT_SCOPE, type RangeSession } from "./RangeSession";
import { flightPosition } from "./ballistics";
import { boreY } from "./gunModels";
import { WEAPONS } from "./weapons";
import { audioManager } from "@/audio/AudioManager";

extend({
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
});
const doc = new Y.Doc();
const sync = { world: new SharedWorld(doc) };
vi.mock("@/sync/GameSyncProvider", () => ({ useGameSync: () => ({ sync }) }));
vi.mock("@/audio/AudioManager", () => ({
  audioManager: {
    playWeaponSound: vi.fn(),
    playTargetHit: vi.fn(),
    playImpact: vi.fn(),
    playCasing: vi.fn(),
    playReload: vi.fn(),
  },
}));

it("reflects the spray at the angle of incidence, even from inside a sheet", () => {
  const normal: [number, number, number] = [0, 0, 1];
  const straight = impactSpray("a", [0, 0, -10], normal, "steel")!;
  expect(straight.reflected.toArray()).toEqual(normal);
  const right = impactSpray("b", [1, 0, -1], normal, "steel")!;
  expect(right.reflected.x).toBeCloseTo(Math.SQRT1_2);
  expect(right.reflected.z).toBeCloseTo(Math.SQRT1_2);
  const left = impactSpray("c", [-4, 0, 3], normal, "steel")!;
  expect(left.reflected.x).toBeCloseTo(-0.8);
  expect(left.reflected.z).toBeCloseTo(-0.6);
  expect(left.normal.z).toBe(-1);
  const floor = impactSpray("d", [0, -1, -1], [0, 2, 0], "concrete")!;
  expect(floor.reflected.y).toBeCloseTo(Math.SQRT1_2);
  expect(floor.reflected.z).toBeCloseTo(-Math.SQRT1_2);
  expect(impactSpray("e", [0, 0, 0], normal, "steel")).toBeUndefined();
});

it("aligns launch and moving tracers with the held barrel, including recoil on the next shot", async () => {
  let range!: RangeSession;
  let gun!: ReturnType<typeof useGunBehavior>;
  const { id } = GUNS.find((g) => g.variant === "dragon")!;
  const def = WEAPONS.dragon;
  function Fixture() {
    const session = useRangeSession(),
      behavior = useGunBehavior();
    const { heldEntityRef } = useEquipment();
    useEffect(() => {
      range = session;
      range.attach(sync.world, 1, "Player");
      range.setConnected([1]);
      heldEntityRef.current = id;
      gun = behavior;
    }, [session, behavior, heldEntityRef]);
    return <RangeEffects />;
  }
  const mount = await createPhysicsScene();
  const { scene, camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  if (!("fov" in camera)) throw new Error("Expected perspective camera");
  camera.position.set(3, 1.8, -40);
  camera.rotation.set(-0.07, 0.02, 0);
  camera.updateMatrixWorld();
  const bull = range.target(0, 4).point;
  const direction = bull.clone().sub(camera.position).normalize();
  const handling = new HeldAim();
  handling.reset(
    def,
    new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), direction),
  );
  let now = 4;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now * 1000);
  onTestFinished(() => {
    clock.mockRestore();
    doc.destroy();
  });
  const shots = vi.fn();
  sync.world.listen(SHOT_SCOPE, shots);
  const trails = scene.getObjectByName("range:trails") as InstancedMesh;
  const impacts = scene.getObjectByName("range:impacts") as InstancedMesh;
  range.start("dragon", "bronze", 0, camera.position);
  advance(0);

  const position = new Vector3(),
    rotation = new Quaternion();
  function tick(i: number) {
    now = 4 + i * PHYSICS_STEP;
    range.advanceBullets(now, () => undefined);
    range.update(now, camera.position, "dragon");
    gun.use!({
      camera,
      id,
      tick: 240 + i,
      direction,
      handling,
      autoAim: true,
      targetIndex: 0,
      deadlineMs: 0,
      manualAim: false,
      moving: true,
      sprinting: false,
      delta: PHYSICS_STEP,
      firing: true,
      firePressed: i === 0,
      reloadPressed: false,
      secondaryPressed: false,
      release: vi.fn(),
    });
    gun.hold(
      {
        camera,
        direction: handling.direction,
        delta: 0,
        moving: true,
        moveX: 1,
        charging: false,
        chargeSeconds: 0,
        bodyY: 0,
        relativeRotation: new Quaternion(),
      },
      position,
      rotation,
    );
    advance(i * PHYSICS_STEP);
    return new Vector3(0, 0, -1).applyQuaternion(rotation);
  }
  function checkBarrel(index: number, axis: Vector3) {
    const shot = shots.mock.calls[index][0];
    const muzzle = new Vector3(0, boreY, def.muzzleZ)
      .applyQuaternion(rotation)
      .add(position);
    expect(new Vector3().fromArray(shot.from).distanceTo(muzzle)).toBeLessThan(
      1e-6,
    );
    const velocity = axis.clone().multiplyScalar(def.speed);
    expect(
      new Vector3().fromArray(shot.velocity).distanceTo(velocity),
    ).toBeLessThan(1e-6);
    return { muzzle, velocity };
  }
  const first = tick(0);
  const { muzzle, velocity } = checkBarrel(0, first);
  // Render between physics steps. The muzzle has not kicked up yet.
  const frame = PHYSICS_STEP / 2;
  now += frame;
  advance(frame);
  expect(trails.count).toBe(1);
  expect(impacts.count).toBe(0);
  expect(audioManager.playTargetHit).not.toHaveBeenCalled();
  const matrix = new Matrix4();
  trails.getMatrixAt(0, matrix);
  const tail = new Vector3(0, -0.5, 0).applyMatrix4(matrix);
  const head = new Vector3(0, 0.5, 0).applyMatrix4(matrix);
  expect(tail.distanceTo(muzzle)).toBeLessThan(1e-5);
  expect(
    head.distanceTo(flightPosition(muzzle, velocity, frame, new Vector3())),
  ).toBeLessThan(1e-5);
  expect(tick(1).y).toBeGreaterThan(first.y);
  for (let i = 2; i < 6; i++) tick(i);
  expect(range.mine?.score).toBe(20);
  expect(trails.count).toBe(0);
  expect(impacts.count).toBe(1);
  impacts.getMatrixAt(0, matrix);
  expect(
    new Vector3().setFromMatrixPosition(matrix).distanceTo(bull),
  ).toBeLessThan(0.001);
  expect(audioManager.playTargetHit).toHaveBeenCalledExactlyOnceWith(
    expect.any(Array),
    true,
  );
  const second = tick(6);
  checkBarrel(1, second);
  expect(second.y).toBeGreaterThan(first.y);
  expect(audioManager.playWeaponSound).toHaveBeenCalledTimes(2);
  const to = bull
    .clone()
    .add(new Vector3(0.25, 0, 0))
    .toArray();
  const cue = { id: "other-player", time: now, to, kind: "target" };
  sync.world.receive(IMPACT_SCOPE, cue);
  sync.world.receive(IMPACT_SCOPE, cue);
  sync.world.receive(IMPACT_SCOPE, { id: "wall", time: now, to });
  expect(audioManager.playTargetHit).toHaveBeenCalledTimes(2);
  expect(audioManager.playTargetHit).toHaveBeenLastCalledWith(to, false);
  expect(audioManager.playWeaponSound).toHaveBeenLastCalledWith(
    expect.any(Array),
    "rifle",
  );
  expect(audioManager.playImpact).not.toHaveBeenCalled();
  for (const surface of ["concrete", "plywood", "steel"]) {
    const contact = {
      id: surface,
      time: now,
      to,
      surface,
      incoming: [4, 0, -3],
      ...(surface === "concrete"
        ? { normal: [0, 0, 1] }
        : { worldNormal: [0, 0, 1], normal: [1, 0, 0], localPoint: [0, 0, 0] }),
    };
    sync.world.receive(IMPACT_SCOPE, contact);
    sync.world.receive(IMPACT_SCOPE, contact);
    expect(audioManager.playImpact).toHaveBeenLastCalledWith(to, surface);
  }
  sync.world.receive(IMPACT_SCOPE, {
    id: "old",
    time: now - 1,
    normal: [0, 0, 1],
    incoming: [4, 0, -3],
    to,
    surface: "steel",
  });
  sync.world.receive(IMPACT_SCOPE, {
    id: "bad",
    time: now,
    to,
    surface: "rifle",
  });
  expect(audioManager.playImpact).toHaveBeenCalledTimes(3);
  advance(6 * PHYSICS_STEP + frame);
  const particles = scene.getObjectByName("range:particles") as ImpactParticles;
  const reflection = particles.geometry.attributes.reflectionMaterial;
  expect(particles.geometry.instanceCount).toBe(3 * 24);
  for (let i = 0; i < 3; i++) {
    expect(reflection.getX(i)).toBeCloseTo(0.8);
    expect(reflection.getZ(i)).toBeCloseTo(0.6);
    expect(reflection.getW(i)).toBe(i);
  }
  range.reloadAction("falcon9", camera.position);
  expect(audioManager.playReload).toHaveBeenCalledExactlyOnceWith(
    camera.position.toArray(),
    true,
  );
  range.reloadAction("dragon", camera.position);
  expect(audioManager.playReload).toHaveBeenLastCalledWith(
    camera.position.toArray(),
    false,
  );
  now += 0.5;
  advance(6 * PHYSICS_STEP + 0.5);
  expect(particles.geometry.instanceCount).toBe(0);
  expect(particles.visible).toBe(false);
});
