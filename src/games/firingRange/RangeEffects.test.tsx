// @vitest-environment happy-dom
import { useEffect } from "react";
import { extend } from "@react-three/fiber";
import { useRapier, CuboidCollider } from "@react-three/rapier";
import {
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  Texture,
  Quaternion,
  Vector3,
} from "three";
import { afterAll, it, expect, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { GUNS } from "@/gameplay/equipment/equipment";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { HeldAim } from "@/gameplay/equipment/HeldAim";
import { FiringRangeProvider, useRangeSession } from "./FiringRangeProvider";
import { useGunBehavior } from "./weapons/useGunBehavior";
import { kestrel } from "@/assets/models/sceneModels";
import { useKestrelFinish } from "./weapons/kestrelFinish";
import { kestrelRig } from "./weapons/kestrel";
import { RangeEffects } from "./RangeEffects";
import {
  impactSpray,
  type ImpactParticles,
} from "@/gameplay/impacts/ImpactParticles";
import {
  BRASS_SCOPE,
  IMPACT_SCOPE,
  SHOT_SCOPE,
  RELOAD_SCOPE,
} from "@/gameplay/impacts/events";
import { RangeSession } from "./RangeSession";
import { flightPosition, MAX_DISTANCE } from "./ballistics/ballistics";
import { boreY, ejectionTime } from "./weapons/gunModels";
import { GRAVITY } from "@/constants/physics";
import { BrassMotion, releaseAge, portOffset } from "./weapons/brassMotion";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import { audioManager } from "@/engine/audio/AudioManager";
import { RANGE, TARGETS } from "@/constants/range";

extend({
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
});
const doc = new Y.Doc();
afterAll(() => doc.destroy());
const sync = { world: new SharedWorld(doc) };
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({ sync }),
}));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: {
    playWeaponSound: vi.fn(),
    playTargetHit: vi.fn(),
    playImpact: vi.fn(),
    playBump: vi.fn(),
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
  const slope = impactSpray("slope", [0, 0, -4], [0, 1, 1], "concrete")!;
  expect(slope.reflected.y).toBeCloseTo(1);
  expect(slope.reflected.z).toBeCloseTo(0);
  expect(impactSpray("e", [0, 0, 0], normal, "steel")).toBeUndefined();
});

it("ejects a single spinning case through the open port and rings where it lands", async () => {
  let now = 1;
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(
    <FiringRangeProvider now={() => now}>
      <CuboidCollider args={[12, 0.1, 5]} position={[0, -0.1, 0]} />
      <RangeEffects />
    </FiringRangeProvider>,
  );
  const mesh = scene.getObjectByName("range:brass") as InstancedMesh;
  const clink = vi.mocked(audioManager.playCasing);
  onTestFinished(() => {
    vi.clearAllMocks();
  });
  const m = new Matrix4();
  const sample = (age: number) => {
    now = 1 + age;
    advance(age);
    mesh.getMatrixAt(0, m);
    return new Vector3().setFromMatrixPosition(m);
  };
  sample(0);
  const shooter = new RangeSession(() => now);
  shooter.attach(sync.world, 1, "Player");
  const eye = new Vector3(0, 1.65, 0);
  // A rightward strafe is faster than the casing's own lateral speed.
  const speed = 5;
  shooter.update(
    now - PHYSICS_STEP,
    eye.clone().setX(-speed * PHYSICS_STEP),
    "falcon9",
  );
  shooter.update(now, eye, "falcon9");
  const shots = vi.fn();
  const stop = sync.world.listen(SHOT_SCOPE, shots);
  shooter.launch(
    "falcon9",
    "first",
    eye,
    new Vector3(0, 1.5 + boreY, WEAPONS.falcon9.muzzleZ),
    new Vector3(0, 0, -1),
    () => undefined,
    new Vector3(1, 0, 0),
  );
  stop();
  shooter.attach(null, 1, "Player");
  sync.world.receive(SHOT_SCOPE, shots.mock.calls[0][0]);
  sample(0.01);
  expect(mesh.count).toBe(0);
  const port = sample(ejectionTime);
  expect(mesh.count).toBe(1);
  expect(port.x - speed * ejectionTime).toBeCloseTo(0.011, 5);
  expect(port.y).toBeCloseTo(1.521, 5);
  expect(port.z).toBeCloseTo(0.0225, 4);
  const moving = sample(ejectionTime + 1 / 144);
  expect(moving.x - port.x).toBeGreaterThan(speed / 144);
  expect(moving.y).toBeGreaterThan(port.y);
  expect(Math.abs(m.elements[8])).toBeGreaterThan(0.1);
  sample(0.45);
  expect(clink).not.toHaveBeenCalled();
  for (let i = 46; i <= 160; i++) sample(i / 100);
  expect(clink).toHaveBeenCalledTimes(3);
  const settled = sample(2);
  const [contact] = clink.mock.calls.at(-1)!;
  expect(settled.x).toBeGreaterThan(1);
  expect(settled.y).toBeCloseTo(0.005, 4);
  expect(settled.distanceTo(new Vector3(...contact))).toBeLessThan(1e-6);
  expect(sample(4)).toEqual(settled);
  sample(7);
  expect(mesh.count).toBe(0);
});

it("hears a mine on the far target once, beyond the gunshot cutoff", async () => {
  const mount = await createPhysicsScene();
  const { camera, advance } = await mount(
    <FiringRangeProvider now={() => 1}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  onTestFinished(() => {
    vi.clearAllMocks();
  });
  camera.position.set(RANGE.x, 1.6, RANGE.firingLine);
  advance(0);
  const { x, y, z } = TARGETS.at(-1)!;
  const from = [x, y, z];
  const mine = { id: "mine", time: 1, from, weapon: "dragon", explosion: true };
  sync.world.receive(SHOT_SCOPE, mine);
  sync.world.receive(SHOT_SCOPE, mine);
  sync.world.receive(SHOT_SCOPE, {
    ...mine,
    id: "rifle",
    explosion: false,
    velocity: [0, 0, -260],
  });
  sync.world.receive(SHOT_SCOPE, { ...mine, id: "stale", time: 0.6 });
  sync.world.receive(SHOT_SCOPE, {
    ...mine,
    id: "distant",
    from: [RANGE.x, 1, RANGE.firingLine - MAX_DISTANCE - 1],
  });
  expect(audioManager.playWeaponSound).toHaveBeenCalledExactlyOnceWith(
    from,
    "explosion",
  );
  const backstop = [RANGE.x, 1, RANGE.back + 1];
  sync.world.receive(SHOT_SCOPE, { ...mine, id: "backstop", from: backstop });
  expect(audioManager.playWeaponSound).toHaveBeenLastCalledWith(
    backstop,
    "explosion",
  );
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
  // Auto aim has already settled on the bull.
  const look = camera.getWorldDirection(new Vector3());
  handling.steer(look, direction, 0, 1, new Vector3());
  let now = 4;
  const origin = vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(0);
  const clock = vi
    .spyOn(performance, "now")
    .mockImplementation(() => now * 1000);
  onTestFinished(() => {
    clock.mockRestore();
    origin.mockRestore();
    vi.clearAllMocks();
  });
  const shots = vi.fn();
  // Movement updates the cone on the firing tick. Capture its radius at
  // launch, before recoil widens it for the next round.
  onTestFinished(
    sync.world.listen(SHOT_SCOPE, (shot) => shots(shot, handling.spread)),
  );
  const trails = scene.getObjectByName("range:trails") as InstancedMesh;
  const impacts = scene.getObjectByName("range:impacts") as InstancedMesh;
  range.start("dragon", 0, 0, camera.position);
  advance(0);

  const position = new Vector3(),
    rotation = new Quaternion();
  function tick(i: number) {
    now = 4 + i * PHYSICS_STEP;
    if (i > 0) camera.position.x += 5 * PHYSICS_STEP;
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
      sprinting: false,
      delta: PHYSICS_STEP,
      firing: true,
      firePressed: i === 0,
      reloadPressed: false,
      secondaryPressed: false,
      constrain: vi.fn(),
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
    const [shot, spread] = shots.mock.calls[index];
    expect(handling.spread).toBeGreaterThan(spread);
    const muzzle = new Vector3(0, boreY, def.muzzleZ)
      .applyQuaternion(rotation)
      .add(position);
    expect(new Vector3().fromArray(shot.from).distanceTo(muzzle)).toBeLessThan(
      1e-6,
    );
    const velocity = new Vector3().fromArray(shot.velocity);
    expect(velocity.length()).toBeCloseTo(def.speed, 6);
    const error = Math.tan(velocity.angleTo(axis));
    expect(error).toBeGreaterThan(0);
    expect(error).toBeLessThanOrEqual(spread);
    return { muzzle, velocity };
  }
  const first = tick(0);
  expect(shots.mock.calls[0][1]).toBe(def.restSpread);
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
  const impact = new Vector3().setFromMatrixPosition(matrix);
  expect(impact.distanceTo(bull)).toBeGreaterThan(0);
  expect(impact.distanceTo(bull)).toBeLessThan(
    muzzle.distanceTo(bull) * def.restSpread,
  );
  const flight = (impact.z - muzzle.z) / velocity.z;
  expect(
    impact.distanceTo(flightPosition(muzzle, velocity, flight, new Vector3())),
  ).toBeLessThan(0.001);
  expect(audioManager.playTargetHit).toHaveBeenCalledExactlyOnceWith(
    expect.any(Array),
    true,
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
  const cue = { id: "other-player", owner: 2, time: now, to, kind: "target" };
  sync.world.receive(IMPACT_SCOPE, cue);
  sync.world.receive(IMPACT_SCOPE, cue);
  sync.world.receive(IMPACT_SCOPE, { id: "wall", time: now, to });
  expect(audioManager.playTargetHit).toHaveBeenCalledTimes(2);
  expect(audioManager.playTargetHit).toHaveBeenLastCalledWith(to, false, false);
  expect(audioManager.playWeaponSound).toHaveBeenLastCalledWith(
    expect.any(Array),
    "rifle",
  );
  expect(audioManager.playImpact).toHaveBeenCalledExactlyOnceWith(
    to,
    "concrete",
    false,
  );
  for (const surface of ["glass", "soft"]) {
    sync.world.receive(IMPACT_SCOPE, { id: surface, time: now, to, surface });
    expect(audioManager.playImpact).toHaveBeenLastCalledWith(
      to,
      surface,
      false,
    );
  }
  sync.world.receive(IMPACT_SCOPE, {
    id: "whip",
    time: now,
    to,
    kind: "melee",
    surface: "steel",
  });
  expect(audioManager.playBump).toHaveBeenCalledExactlyOnceWith(
    to,
    "clatter",
    0.85,
    1,
  );
  for (const surface of ["concrete", "plywood", "steel", "obsidian"]) {
    const contact = {
      id: surface,
      owner: 1,
      weapon: "dragon",
      time: now,
      to,
      surface,
      incoming: [4, 0, -3],
      ...(surface === "concrete" || surface === "obsidian"
        ? { normal: [0, 0, 1] }
        : { worldNormal: [0, 0, 1], normal: [1, 0, 0], localPoint: [0, 0, 0] }),
    };
    sync.world.emit(IMPACT_SCOPE, contact);
    sync.world.receive(IMPACT_SCOPE, contact);
    expect(audioManager.playImpact).toHaveBeenLastCalledWith(to, surface, true);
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
  expect(audioManager.playImpact).toHaveBeenCalledTimes(7);
  advance(6 * PHYSICS_STEP + frame);
  const particles = scene.getObjectByName("range:particles") as ImpactParticles;
  const count = (surface: string) =>
    scene
      .getObjectByName("range:chunks:" + surface)!
      .children.reduce((sum, mesh) => sum + (mesh as InstancedMesh).count, 0);
  expect(count("concrete")).toBe(6);
  expect(count("obsidian")).toBe(6);
  expect(scene.getObjectByName("range:chunks:plywood")).toBeUndefined();
  expect(scene.getObjectByName("range:chunks:steel")).toBeUndefined();
  const reflection = particles.geometry.attributes.reflectionMaterial;
  expect(particles.geometry.instanceCount).toBe(4);
  for (const [i, material] of [0, 1, 2, 4].entries()) {
    expect(reflection.getX(i)).toBeCloseTo(0.8);
    expect(reflection.getZ(i)).toBeCloseTo(0.6);
    expect(reflection.getW(i)).toBe(material);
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
  // The sparks have gone, but the splinters are still falling.
  expect(particles.geometry.instanceCount).toBe(3);
  expect(reflection.getW(0)).toBe(0);
  expect(reflection.getW(1)).toBe(1);
  expect(reflection.getW(2)).toBe(4);
  expect(particles.geometry.attributes.pointAge.getW(0)).toBeCloseTo(0.5);
  now += 2.04;
  advance(6 * PHYSICS_STEP + 2.54);
  expect(particles.geometry.instanceCount).toBe(2);
  expect(reflection.getW(0)).toBe(0);
  expect(reflection.getW(1)).toBe(4);
  now += 0.02;
  advance(6 * PHYSICS_STEP + 2.56);
  expect(particles.geometry.instanceCount).toBe(0);
  expect(particles.visible).toBe(false);
  expect(count("concrete")).toBe(6);
  expect(count("obsidian")).toBe(6);
});

it("waits for the B-36 rear stroke and ejects once at the new position", async () => {
  let now = 1;
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(
    <FiringRangeProvider now={() => now}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  const brass = scene.getObjectByName("range:brass") as InstancedMesh;
  const range = new RangeSession(() => now);
  range.attach(sync.world, 1, "Test");
  onTestFinished(() => {
    range.attach(null, 1, "Test");
    vi.clearAllMocks();
  });
  const eye = new Vector3(0, 1.65, 0);
  advance(0);
  range.update(now, eye, "b36");
  range.launch(
    "b36",
    "test",
    eye,
    new Vector3(0, 1.5, -1),
    new Vector3(0, 0, -1),
    () => undefined,
  );
  expect(audioManager.playWeaponSound).toHaveBeenCalledWith(
    [0, 1.5, -1],
    "heavy",
  );
  now += 0.45;
  advance(0.45);
  expect(brass.count).toBe(0);
  const cues = vi.fn();
  const stop = sync.world.listen(RELOAD_SCOPE, cues);
  now += 0.05;
  range.update(now, eye, "b36");
  range.ejectBrass(new Vector3(1, 1.5, 0), new Quaternion());
  stop();
  advance(0.05);
  expect(brass.count).toBe(1);
  const transform = new Matrix4();
  brass.getMatrixAt(0, transform);
  expect(new Vector3().setFromMatrixPosition(transform).x).toBeCloseTo(1.009);
  now += 0.2;
  advance(0.2);
  sync.world.receive(RELOAD_SCOPE, cues.mock.calls[0][0]);
  advance(0);
  expect(brass.count).toBe(1);
  expect(audioManager.playReload).toHaveBeenCalledExactlyOnceWith(
    expect.any(Array),
    "eject",
  );
  for (const action of ["align", "clip", "reset", "shut"] as const) {
    range.reloadAction("b36", eye, action);
    expect(audioManager.playReload).toHaveBeenLastCalledWith(
      eye.toArray(),
      action,
    );
  }
  expect(audioManager.playReload).toHaveBeenCalledTimes(5);
});

it("keeps rimmed cases through firing and ejects exactly the spent chambers once", async () => {
  let now = 1;
  const mount = await createPhysicsScene();
  const environment = new Texture();
  let model: ReturnType<typeof kestrelRig>;
  let range!: RangeSession;
  function Assembly() {
    range = useRangeSession();
    const finish = useKestrelFinish();
    useEffect(() => {
      model = kestrelRig(finish, environment);
      return () => model.dispose();
    }, [finish]);
    return <RangeEffects environment={environment} />;
  }
  const { scene, advance } = await mount(
    <FiringRangeProvider now={() => now}>
      <Assembly />
    </FiringRangeProvider>,
  );
  onTestFinished(() => environment.dispose());
  range.attach(sync.world, 1, "Test");
  const cue = vi.fn();
  const stop = sync.world.listen(RELOAD_SCOPE, cue);
  onTestFinished(() => {
    stop();
    range.attach(null, 1, "Test");
    vi.clearAllMocks();
  });
  const eye = new Vector3(0, 1.65, 0);
  advance(0);
  range.update(now, eye, "kestrel");
  range.launch(
    "kestrel",
    "test",
    eye,
    new Vector3(0, 1.5, -1),
    new Vector3(0, 0, -1),
    () => undefined,
  );
  expect(audioManager.playWeaponSound).toHaveBeenCalledWith(
    [0, 1.5, -1],
    "revolver",
  );
  const cases = scene.getObjectByName("range:rimmed") as InstancedMesh;
  now += 0.1;
  advance(0.1);
  expect(cases.count).toBe(0);
  expect((scene.getObjectByName("range:brass") as InstancedMesh).count).toBe(0);
  range.update(now, eye, "kestrel");
  range.ejectBrass(eye, new Quaternion(), 3);
  sync.world.receive(RELOAD_SCOPE, cue.mock.calls[0][0]);
  advance(0);
  expect(cases.geometry).toBe(kestrel.Case);
  const metal = cases.material as MeshPhysicalMaterial;
  expect(metal).toBeInstanceOf(MeshPhysicalMaterial);
  for (const field of [
    "map",
    "normalMap",
    "roughnessMap",
    "aoMap",
    "metalnessMap",
    "specularIntensityMap",
    "envMap",
    "metalness",
    "roughness",
    "vertexColors",
    "envMapIntensity",
  ] as const) {
    expect(metal[field]).toBe(model!.drum.material[field]);
  }
  expect(cases.count).toBe(3);
  const transform = new Matrix4();
  for (let i = 0; i < 3; i++) {
    cases.getMatrixAt(i, transform);
    expect(transform.elements[12]).toBeLessThan(-0.02);
  }
  expect(audioManager.playReload).toHaveBeenCalledExactlyOnceWith(
    eye.toArray(),
    "eject",
  );
  const beats = ["pop", "single", "clip", "shut", "spin", "spin"] as const;
  for (const beat of beats) {
    range.reloadAction("kestrel", eye, beat);
    sync.world.receive(RELOAD_SCOPE, cue.mock.calls.at(-1)![0]);
  }
  expect(
    vi.mocked(audioManager.playReload).mock.calls.map((call) => call[1]),
  ).toEqual(["eject", ...beats]);

  // A peer's event can arrive before the corresponding spent-count
  // checkpoint. Follow the actual sender's moving rig, not the ID text.
  const guide = model!.ejector;
  guide.bind(range.ejectors, 42);
  guide.age = 0;
  guide.group.position.set(2, 1.4, 0);
  sync.world.receive(
    RELOAD_SCOPE,
    { ...cue.mock.calls[0][0], id: "1:fake", time: now },
    42,
  );
  advance(0);
  expect(cases.count).toBe(6);
  cases.getMatrixAt(0, transform);
  const x = transform.elements[12];
  expect(x).toBeGreaterThan(1.93);
  guide.group.position.x += 0.4;
  now += 0.01;
  guide.age = 0.01;
  advance(0.01);
  cases.getMatrixAt(0, transform);
  expect(transform.elements[12]).toBeCloseTo(x + 0.4, 5);
  guide.bind(range.ejectors);
  expect(range.ejectors.size).toBe(0);
});

it("hears and shows a local hit regardless of timestamp, and doesn't trust a peer's owner field", async () => {
  vi.clearAllMocks();
  onTestFinished(() => {
    vi.clearAllMocks();
  });
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(
    <FiringRangeProvider now={() => 100}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  advance(0);
  const cue = {
    id: "clock-test",
    owner: -1,
    time: 100,
    to: [0, 1, -2],
    kind: "bullseye",
  };
  sync.world.emit(IMPACT_SCOPE, { ...cue, time: -3500 });
  advance(0.01);
  expect(audioManager.playTargetHit).toHaveBeenCalledExactlyOnceWith(
    cue.to,
    true,
    true,
  );
  expect((scene.getObjectByName("range:impacts") as InstancedMesh).count).toBe(
    1,
  );
  for (const time of [NaN, Infinity, undefined, "100", 101, 99])
    sync.world.receive(IMPACT_SCOPE, { ...cue, time, id: String(time) });
  const remote = { ...cue, id: "remote-test" };
  sync.world.receive(IMPACT_SCOPE, remote);
  sync.world.receive(IMPACT_SCOPE, remote);
  expect(audioManager.playTargetHit).toHaveBeenCalledTimes(2);
  expect(audioManager.playTargetHit).toHaveBeenLastCalledWith(
    cue.to,
    true,
    false,
  );
});

it.each([-3600, 3600])(
  "translates a peer %i seconds away exactly once for hits, shots and reloads",
  async (skew) => {
    vi.clearAllMocks();
    const peer = new Y.Doc();
    const sender = new SharedWorld(peer, (scope, cue) =>
      sync.world.receive(scope, cue, 7),
    );
    sync.world.clock.observe(7, (100 + skew) * 1000, 100000);
    onTestFinished(() => {
      peer.destroy();
      sync.world.clock.remove(7);
      vi.clearAllMocks();
    });
    const mount = await createPhysicsScene();
    const { advance, scene } = await mount(
      <FiringRangeProvider now={() => 100.04}>
        <RangeEffects />
      </FiringRangeProvider>,
    );
    advance(0);
    const shot = {
      id: "ordered",
      owner: 1,
      from: [0, 1, 0],
      time: 100 + skew,
      weapon: "kestrel",
      velocity: [0, 0, -380],
    };
    const hit = {
      ...shot,
      to: [0, 1, -10],
      kind: "target",
      time: shot.time + 0.03,
    };
    const action = { ...shot, id: "reload", action: "shut" };
    for (let i = 0; i < 2; i++) {
      sender.emit(IMPACT_SCOPE, hit);
      sender.emit(SHOT_SCOPE, shot);
      sender.emit(RELOAD_SCOPE, action);
    }
    advance(0.01);
    expect(audioManager.playTargetHit).toHaveBeenCalledExactlyOnceWith(
      hit.to,
      false,
      false,
    );
    expect(audioManager.playWeaponSound).toHaveBeenCalledExactlyOnceWith(
      shot.from,
      "revolver",
    );
    expect(audioManager.playReload).toHaveBeenCalledExactlyOnceWith(
      shot.from,
      "shut",
    );
    expect(
      (scene.getObjectByName("range:impacts") as InstancedMesh).count,
    ).toBe(1);
    expect((scene.getObjectByName("range:trails") as InstancedMesh).count).toBe(
      1,
    );
  },
);

it("keeps a local volley, reload, casing, melee and hit through clock jumps and a stalled draw", async () => {
  vi.clearAllMocks();
  onTestFinished(() => {
    vi.clearAllMocks();
  });
  const mount = await createPhysicsScene();
  let local = 1;
  const { advance, scene } = await mount(
    <FiringRangeProvider now={() => local}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  advance(0);
  const from = [0, 1.6, 0],
    to = [0, 1, -3];
  for (const jump of [-3600, -20, 0.6, 20, 3600]) {
    const shot = {
      id: "shot" + jump,
      time: local + jump,
      weapon: "falcon9",
      from,
      velocity: [0, 0, -350],
    };
    sync.world.emit(SHOT_SCOPE, shot);
    sync.world.emit(RELOAD_SCOPE, { ...shot, id: "reload" + jump });
    sync.world.emit(IMPACT_SCOPE, { ...shot, to, kind: "target" });
    sync.world.emit(IMPACT_SCOPE, {
      ...shot,
      id: "melee" + jump,
      to,
      kind: "melee",
      surface: "steel",
    });
  }
  local += 0.4;
  advance(0.4);
  expect(audioManager.playWeaponSound).toHaveBeenCalledTimes(5);
  expect(audioManager.playTargetHit).toHaveBeenCalledTimes(5);
  expect(audioManager.playBump).toHaveBeenCalledTimes(5);
  expect(audioManager.playReload).toHaveBeenCalledTimes(5);
  expect((scene.getObjectByName("range:impacts") as InstancedMesh).count).toBe(
    10,
  );
  expect((scene.getObjectByName("range:trails") as InstancedMesh).count).toBe(
    0,
  );
  expect((scene.getObjectByName("range:brass") as InstancedMesh).count).toBe(5);
  local += 0.2;
  advance(0.6);
  expect((scene.getObjectByName("range:impacts") as InstancedMesh).count).toBe(
    0,
  );
});

it("does not cull local audio or brass against the previous camera after a respawn", async () => {
  vi.clearAllMocks();
  const mount = await createPhysicsScene();
  let now = 100;
  const { advance, camera, scene } = await mount(
    <FiringRangeProvider now={() => now}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  advance(0);
  camera.position.set(72, 1.8, 0);
  const shot = {
    id: "shot",
    from: camera.position.toArray(),
    time: 100,
    weapon: "falcon9",
    velocity: [0, 0, -350],
  };
  sync.world.emit(SHOT_SCOPE, shot);
  sync.world.emit(RELOAD_SCOPE, { ...shot, id: "reload" });
  now += 0.1;
  advance(0.1);
  expect(audioManager.playWeaponSound).toHaveBeenCalledOnce();
  expect(audioManager.playReload).toHaveBeenCalledOnce();
  expect((scene.getObjectByName("range:brass") as InstancedMesh).count).toBe(1);
});

it("does not let a peer pre-empt local feedback with a matching ID", async () => {
  vi.clearAllMocks();
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <FiringRangeProvider now={() => 100}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  advance(0);
  const shot = {
    id: "same",
    from: [0, 1, 0],
    time: 100,
    weapon: "falcon9",
    velocity: [0, 0, -350],
  };
  const hit = { ...shot, to: [0, 1, -5], kind: "target" };
  const reload = { ...shot, id: "reload" };
  sync.world.receive(IMPACT_SCOPE, hit);
  sync.world.receive(SHOT_SCOPE, shot);
  sync.world.receive(RELOAD_SCOPE, reload);
  vi.clearAllMocks();
  sync.world.emit(SHOT_SCOPE, shot);
  sync.world.receive(IMPACT_SCOPE, hit);
  sync.world.emit(IMPACT_SCOPE, hit);
  sync.world.emit(RELOAD_SCOPE, reload);
  expect(audioManager.playTargetHit).toHaveBeenCalledExactlyOnceWith(
    hit.to,
    false,
    true,
  );
  expect(audioManager.playReload).toHaveBeenCalledOnce();
  expect(audioManager.playWeaponSound).toHaveBeenCalledOnce();
});

// The first floor sweep is a full physics step even at 144 Hz. Read
// the chord before the reusable ray is overwritten. This includes the
// automatics whose brass is only heard, and exercises both bus paths.
it.each([30, 60, 144])(
  "carries the world-space port tangent into local and peer brass at %i Hz",
  async (fps) => {
    let now = 10,
      clock = 0;
    let physics!: ReturnType<typeof useRapier>["world"];
    function Probe() {
      physics = useRapier().rapier.World.prototype;
      return <RangeEffects />;
    }
    const mount = await createPhysicsScene();
    const { camera, advance } = await mount(
      <FiringRangeProvider now={() => now}>
        <Probe />
      </FiringRangeProvider>,
    );
    advance(0);
    let first: Vector3 | undefined;
    let sweeps = 0;
    const later = new Vector3();
    const origin = new Vector3();
    const cast = vi
      .spyOn(physics, "castRayAndGetNormal")
      .mockImplementation((ray) => {
        if (!first) {
          origin.copy(ray.origin);
          first = new Vector3().copy(ray.dir).divideScalar(PHYSICS_STEP);
          first.y -= (GRAVITY * PHYSICS_STEP) / 2;
        }
        if (sweeps++ === 6) {
          later.copy(ray.dir).divideScalar(PHYSICS_STEP);
          later.y -= GRAVITY * PHYSICS_STEP * 6.5;
        }
        return null;
      });
    onTestFinished(() => {
      cast.mockRestore();
      vi.clearAllMocks();
    });
    const at = new Vector3(0.12, -0.14, -0.37);
    const turns = [
      [0, 0, 0, 0],
      [0, 1, 0, 0],
      [0, -1, 0, 0],
      [1, 0, 0, 0],
      [-1, 0, 0, 0],
      [0, 1, 3, 0],
      [0, 1, 0, 4],
      [0, -1, 0, -6],
      // Stop or reverse a left flick precisely as the case detaches.
      [0, 2, 0, 0, 0],
      [0, 2, 0, 0, -2],
    ];
    const zero = [0, 0, 0];
    for (const weapon of Object.keys(WEAPONS) as WeaponId[]) {
      const drum = weapon === "kestrel",
        bolt = weapon === "b36";
      let impulse: Vector3 | undefined;
      for (const [pitch, yaw, x, y, afterwards = yaw] of turns) {
        const body = new Vector3(x, y, 0),
          omega = new Vector3(pitch, yaw, 0).multiplyScalar(Math.PI);
        const hand = new Vector3(0, 0.025, -0.04);
        const motion = new BrassMotion();
        for (let tick = -6; tick <= 0; tick++) {
          const t = tick * PHYSICS_STEP;
          camera.position.copy(body).multiplyScalar(t);
          camera.rotation.set(omega.x * t, omega.y * t, 0);
          if (tick)
            motion.record(
              tick,
              camera,
              at
                .clone()
                .addScaledVector(hand, t)
                .applyQuaternion(camera.quaternion)
                .add(camera.position),
              camera.quaternion,
            );
        }
        const carry = motion.at(0, camera, at, camera.quaternion, body, weapon);
        const port = portOffset(weapon, new Vector3()).add(at);
        const v = body
          .clone()
          .add(hand)
          .add(new Vector3().crossVectors(omega, port));
        expect(
          new Vector3(...carry.shooterVelocity).distanceTo(v),
        ).toBeLessThan(1e-7);
        for (const peer of [false, true]) {
          const stamp = (now += 7);
          advance((clock += 1 / fps));
          first = undefined;
          sweeps = 0;
          const emit = (scope: string, record: Record<string, unknown>) =>
            peer
              ? sync.world.receive(scope, record, 37)
              : sync.world.emit(scope, record);
          const common = {
            id: "case",
            weapon,
            time: stamp,
            from: port.toArray(),
            action: "eject",
            spent: 1,
            forward: [0, 0, -1],
            right: [1, 0, 0],
          };
          if (drum || bolt)
            emit(RELOAD_SCOPE, {
              ...common,
              ...(bolt ? carry : { shooterVelocity: zero }),
            });
          else
            emit(SHOT_SCOPE, {
              ...common,
              ...carry,
              from: at
                .clone()
                .add(new Vector3(0, boreY, WEAPONS[weapon].muzzleZ))
                .toArray(),
              velocity: [0, 0, -300],
            });
          const delay = drum
            ? releaseAge
            : weapon === "falcon9"
              ? ejectionTime
              : 0;
          for (let frame = 1; sweeps <= 6 && frame < fps; frame++) {
            now = stamp + frame / fps;
            const flight = frame / fps - delay;
            camera.rotation.set(
              omega.x * flight,
              (flight < 0 ? yaw : afterwards) * Math.PI * flight,
              0,
            );
            camera.position.copy(body).multiplyScalar(flight);
            if (drum && frame === Math.ceil(releaseAge * fps)) {
              const release = {
                ...common,
                ...carry,
                time: stamp + releaseAge,
                rotation: [0, 0, 0, 1],
              };
              if (peer)
                sync.world.receive(
                  BRASS_SCOPE,
                  { ...release, shooterVelocity: [15, 0, 0] },
                  42,
                );
              emit(BRASS_SCOPE, {
                ...release,
                shooterVelocity: [15, 0, 0],
                angularVelocity: [1e6, 0, 0],
              });
              emit(BRASS_SCOPE, { ...release, shooterVelocity: [1e6, 0, 0] });
              emit(BRASS_SCOPE, release);
            }
            advance((clock += 1 / fps));
          }
          expect(first).toBeDefined();
          expect(sweeps).toBeGreaterThan(6);
          expect(later.distanceTo(first!), weapon).toBeLessThan(1e-6);
          // Subtract the seeded ejection impulse from the stationary reference.
          // The rimmed case has already fallen for 22 ms in world gravity.
          const point = drum
            ? origin.clone().setY(origin.y - 0.5 * GRAVITY * 0.022 ** 2)
            : port;
          const expected = body
            .clone()
            .add(hand)
            .add(new Vector3().crossVectors(omega, point));
          impulse ??= new Vector3().subVectors(first!, expected);
          expect(expected.add(impulse).distanceTo(first!), weapon).toBeLessThan(
            1e-5,
          );
        }
      }
    }
  },
);

it("converges on one free flight when the release beats the eject cue or arrives after prediction", async () => {
  const mount = await createPhysicsScene();
  let now = 50;
  const { scene, advance } = await mount(
    <FiringRangeProvider now={() => now}>
      <RangeEffects />
    </FiringRangeProvider>,
  );
  const mesh = scene.getObjectByName("range:rimmed") as InstancedMesh;
  advance(0);
  vi.clearAllMocks();
  onTestFinished(() => {
    vi.clearAllMocks();
  });
  let reference: number[] | undefined;
  for (const delivery of ["ordered", "early", "late"]) {
    const stamp = (now += 7);
    advance(now);
    const eject = () =>
      sync.world.receive(
        RELOAD_SCOPE,
        {
          id: "batch",
          time: stamp,
          action: "eject",
          weapon: "kestrel",
          spent: 1,
          from: [0, 1, 0],
          right: [1, 0, 0],
          forward: [0, 0, -1],
        },
        12,
      );
    const release = (x = -1) =>
      sync.world.receive(
        BRASS_SCOPE,
        {
          id: "batch",
          time: stamp + releaseAge,
          from: [-0.04, 1, -0.03],
          rotation: [0, 0, 0, 1],
          shooterVelocity: [x, 0, 0],
          angularVelocity: [0, 2, 0],
        },
        12,
      );
    if (delivery !== "early") eject();
    now = stamp + releaseAge;
    if (delivery === "late") {
      now += 0.035;
      advance(now);
    }
    release();
    release(10);
    if (delivery === "early") eject();
    now = stamp + 0.25;
    advance(now);
    expect(mesh.count).toBe(1);
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    expect(m.elements[12]).toBeLessThan(-0.22);
    reference ??= m.elements;
    expect(m.elements).toEqual(reference);
  }
  expect(audioManager.playReload).toHaveBeenCalledTimes(3);
});
