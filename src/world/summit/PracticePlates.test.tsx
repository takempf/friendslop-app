// @vitest-environment happy-dom
import { extend } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { PropWorld } from "@/gameplay/props/PropWorld";
import {
  BallCollider,
  CuboidCollider,
  RigidBody,
  useRapier,
} from "@react-three/rapier";
import {
  BatchedMesh,
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { it, expect, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { RangeSession } from "@/games/firingRange/RangeSession";
import { shotImpulse } from "@/gameplay/equipment/weapons";
import { RANGE } from "@/constants/range";
import { BALL_RADIUS } from "@/constants/basketball";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { rooms } from "./layout";
import { PlateMount, PracticePlates } from "./PracticePlates";
import {
  plates,
  PLATE_SCOPE,
  REPAIR_SECONDS,
  strikePlates,
  fractureAge,
  type Fracture,
} from "./plates";

const sound = vi.fn();
let world: SharedWorld;
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({ myId: 1, sync: { world } }),
}));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: { playCeramicSound: (p: unknown) => sound(p) },
}));
vi.mock("./materials/markings", () => ({
  signal: { orange: "#ff4b16" },
  plateInk: () => new CanvasTexture(document.createElement("canvas")),
}));
extend({ BoxGeometry, CylinderGeometry, InstancedMesh, MeshStandardMaterial });

it("ignores shots outside the ceramic face and never extends a broken plate's timer", () => {
  const doc = new Y.Doc();
  onTestFinished(() => doc.destroy());
  const shared = new SharedWorld(doc);
  const p = plates[0];
  const face = new Vector3(...p.face);
  strikePlates(shared, 2, face.clone().addScalar(0.4), 7);
  strikePlates(shared, 2, face.clone().add(new Vector3(0.26, 0.26, 0)), 7);
  strikePlates(
    shared,
    2,
    face.clone().add(new Vector3(0, 0, 0.18)),
    7,
    BALL_RADIUS,
  );
  expect(shared.records(PLATE_SCOPE).size).toBe(0);
  strikePlates(shared, 2, face, 8);
  strikePlates(shared, 3, face, 9);
  expect(shared.records(PLATE_SCOPE).get(p.id)).toEqual({
    owner: 2,
    time: 8,
    contact: { x: 0, y: 0 },
  });
  strikePlates(shared, 3, face, 8 + REPAIR_SECONDS);
  expect(shared.records(PLATE_SCOPE).get(p.id)).toEqual({
    owner: 3,
    time: 8 + REPAIR_SECONDS,
    contact: { x: 0, y: 0 },
  });
  expect(fractureAge(shared, { owner: 1, time: NaN }, 9)).toBe(Infinity);
  expect(fractureAge(shared, { owner: 1, time: 100 }, 9)).toBe(Infinity);
});

it.each([30, 144])(
  "only breaks under a hard local ball impact at %i FPS",
  async (fps) => {
    const doc = new Y.Doc();
    onTestFinished(() => doc.destroy());
    world = new SharedWorld(doc);
    const targets = rooms
      .flatMap((room) => room.colliders)
      .filter((c) => c.plate);
    function Fixture() {
      const { registerBody, ownedEntityIds } = useEquipment();
      return (
        <>
          <RigidBody type="fixed" colliders={false}>
            {targets.map((c) => (
              <PlateMount key={c.plate!.id} {...c} id={c.plate!.id} />
            ))}
          </RigidBody>
          {targets.map(({ plate }, id) => {
            const [x, y, z] = plate!.face;
            return (
              <RigidBody
                key={id}
                position={[x, y, z + 1.15]}
                linearVelocity={[0, 0, -13]}
                colliders={false}
                ref={(body) => {
                  registerBody(id, body);
                  if (body && id === 0) ownedEntityIds.current.add(id);
                }}
              >
                <BallCollider
                  args={[BALL_RADIUS]}
                  restitution={0.84}
                  mass={0.62}
                />
              </RigidBody>
            );
          })}
        </>
      );
    }
    const mount = await createPhysicsScene();
    const { advance } = await mount(
      <EquipmentProvider>
        <Fixture />
      </EquipmentProvider>,
    );
    for (let i = 0; i < fps / 2; i++) advance(i / fps);
    expect([...world.records(PLATE_SCOPE).keys()]).toEqual([plates[0].id]);
  },
);

it("only the thrower's simulation reports a hard crate impact", async () => {
  const doc = new Y.Doc();
  onTestFinished(() => doc.destroy());
  world = new SharedWorld(doc);
  const targets = rooms
    .flatMap((room) => room.colliders)
    .filter((c) => c.plate)
    .slice(0, 2);
  function Fixture() {
    const { world: physics, rapier } = useRapier();
    useLayoutEffect(() => {
      const props = new PropWorld(rapier, physics);
      for (const [i, { plate }] of targets.entries()) {
        const [x, y, z] = plate!.face;
        props.add("crate", x, y, z + 1.2);
        props.launch(i, new Vector3(0, 0, -1), null, i + 1);
      }
    }, [physics, rapier]);
    return (
      <RigidBody type="fixed" colliders={false}>
        {targets.map((c) => (
          <PlateMount key={c.plate!.id} {...c} id={c.plate!.id} />
        ))}
      </RigidBody>
    );
  }
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <EquipmentProvider>
      <Fixture />
    </EquipmentProvider>,
  );
  for (let i = 0; i < 30; i++) advance(i / 60);
  expect([...world.records(PLATE_SCOPE).keys()]).toEqual([
    targets[0].plate!.id,
  ]);
});

it("replicates impacts, applies clock offsets on late join and reassembles without a second packet", async () => {
  const source = new Y.Doc(),
    peer = new Y.Doc();
  onTestFinished(() => {
    source.destroy();
    peer.destroy();
  });
  const range = new RangeSession();
  range.attach(new SharedWorld(source), 7, "P1");
  world = new SharedWorld(peer);
  const epoch = Date.now() / 1000;
  // The shooter's clock runs five seconds ahead of the spectator.
  world.clock.observe(7, (epoch + 5) * 1000, epoch * 1000);
  const start = new Vector3(RANGE.x, 1.83, RANGE.firingLine + 1.4);
  const plate = plates[0];
  range.effect(start, new Vector3(...plate.face), "falcon9", epoch + 5);
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(source));
  const hit = world.records<Fracture>(PLATE_SCOPE).get(plate.id);
  expect(fractureAge(world, hit, epoch + 1)).toBeCloseTo(1);

  let physics!: ReturnType<typeof useRapier>;
  function Fixture() {
    physics = useRapier();
    return (
      <>
        <PracticePlates />
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider
            position={[RANGE.x, -0.5, RANGE.firingLine]}
            args={[40, 0.5, 40]}
          />
        </RigidBody>
      </>
    );
  }
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(<Fixture />);
  const [intact] = scene.children.filter(
    (obj): obj is InstancedMesh => obj instanceof InstancedMesh,
  );
  const bursts = () =>
    scene
      .getObjectByName("practice:chips")!
      .children.filter((obj): obj is BatchedMesh => obj instanceof BatchedMesh);
  let now = epoch + 1;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now * 1000);
  onTestFinished(() => clock.mockRestore());
  advance(0);
  expect(intact.count).toBe(plates.length - 1);
  expect(bursts()).toHaveLength(0);
  expect(sound).not.toHaveBeenCalled();

  // A fresh impact and an explosion arrive in the same document update.
  const strike = new Vector3(...plates[1].face);
  const incoming = strike.clone().sub(start).normalize().toArray();
  range.effect(start, strike, "falcon9", now + 5, false, "plate", { incoming });
  range.explode(
    new Vector3(RANGE.x, 5.2, plates[2].face[2]),
    now + 5,
    undefined,
  );
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(source));
  const state = Y.encodeStateVector(peer);
  expect(
    world.records<Fracture>(PLATE_SCOPE).get(plates[1].id)?.contact,
  ).toEqual({
    x: 0,
    y: 0,
    incoming,
    impulse: shotImpulse("falcon9"),
  });
  // The mount reflects the normal component but preserves sideways travel.
  advance(0.001);
  const momentum = new Vector3();
  physics.world.forEachRigidBody((body) => {
    if (body.isDynamic() && strike.distanceTo(body.translation()) < 0.09)
      momentum.addScaledVector(body.linvel(), body.mass());
  });
  expect(momentum.x).toBeLessThan(-0.4);
  expect(momentum.z).toBeGreaterThan(0.6);
  advance(0.02);
  advance(0.04);
  expect(sound).toHaveBeenCalledTimes(3);
  expect(intact.count).toBe(0);
  expect(bursts()).toHaveLength(3);
  const [chips] = bursts();
  expect(physics.world.bodies.len()).toBe(
    bursts().reduce((n, b) => n + b.instanceCount, 1),
  );
  const m = new Matrix4();
  chips.getMatrixAt(0, m);
  const position = new Vector3().setFromMatrixPosition(m);
  const ray = new physics.rapier.Ray(position, { x: 0, y: -1, z: 0 });
  expect(
    physics.world.castRay(ray, 10, true, undefined, GROUND_RAY_COLLISION_GROUPS)
      ?.timeOfImpact,
  ).toBeCloseTo(position.y, 3);
  for (let i = 3; i <= 50; i++) advance(i / 50);
  chips.getMatrixAt(0, m);
  expect(new Vector3().setFromMatrixPosition(m).y).toBeLessThan(position.y);
  for (let i = 51; i <= 249; i++) advance(i / 50);
  expect(bursts()).toHaveLength(3);
  chips.getMatrixAt(0, m);
  expect(new Vector3().setFromMatrixScale(m).x).toBeCloseTo(1);
  advance(5.04);
  expect(bursts()).toHaveLength(0);
  expect(physics.world.bodies.len()).toBe(1);
  now += REPAIR_SECONDS;
  advance(5.06);
  expect(intact.count).toBe(plates.length);
  expect(Y.encodeStateVector(peer)).toEqual(state);
  expect(world.records(PLATE_SCOPE).size).toBe(plates.length);
});
