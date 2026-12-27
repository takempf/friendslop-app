// @vitest-environment happy-dom
import { extend } from "@react-three/fiber";
import {
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { it, expect, onTestFinished, vi } from "vitest";
import { HELD_BALL_COLLISION_GROUPS } from "@/constants/physics";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { GUNS } from "@/gameplay/equipment/equipment";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { Guns } from "./Guns";
import { useGunBehavior } from "./useGunBehavior";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { FiringRangeProvider, useRangeSession } from "../FiringRangeProvider";
import { HeldAim } from "@/gameplay/equipment/HeldAim";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import * as Y from "yjs";
import { RELOAD_SCOPE } from "@/gameplay/impacts/events";

extend({ Group, Mesh, MeshBasicMaterial, MeshStandardMaterial });

async function timingScene() {
  let equipment!: ReturnType<typeof useEquipment>,
    gun!: ReturnType<typeof useGunBehavior>,
    range!: ReturnType<typeof useRangeSession>;
  function Fixture() {
    equipment = useEquipment();
    gun = useGunBehavior();
    range = useRangeSession();
    return <Guns />;
  }
  let epoch = 100;
  const mount = await createPhysicsScene();
  const { camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider now={() => epoch}>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  const doc = new Y.Doc();
  onTestFinished(() => doc.destroy());
  const world = new SharedWorld(doc);
  range.attach(world, 1, "Player");
  camera.position.set(0, 1.8, 0);
  advance(0);
  let elapsed = 0;
  const handling = new HeldAim(),
    direction = new Vector3(0, 0, -1),
    position = new Vector3(),
    rotation = new Quaternion();
  function equip(weapon: keyof typeof WEAPONS, ammo: number) {
    const { id } = GUNS.find((g) => g.variant === weapon)!;
    equipment.heldEntityRef.current = id;
    equipment.ownerIds.current.set(id, 1);
    equipment.entityGameData.current.set(id, { ammo, spent: 6 - ammo });
    handling.reset(WEAPONS[weapon], camera.quaternion);
    return {
      id,
      part: (name: string) =>
        equipment.visualRefs.current[id]!.getObjectByName(name)!,
      handling,
      direction,
      step(
        tick: number,
        action?: "fire" | "reload" | "secondary",
        targetIndex = -1,
        manualAim = false,
        autoAim = false,
      ) {
        range.update(100 + tick * PHYSICS_STEP, camera.position, weapon);
        gun.use!({
          camera,
          id,
          tick,
          direction,
          handling,
          delta: PHYSICS_STEP,
          autoAim,
          targetIndex,
          deadlineMs: 0,
          manualAim,
          sprinting: false,
          firing: action === "fire",
          firePressed: action === "fire",
          reloadPressed: action === "reload",
          secondaryPressed: action === "secondary",
          constrain() {},
          release() {},
        });
      },
      draw(t: number, skew: number) {
        epoch = 100 + t + skew;
        world.clock.remove(1);
        world.clock.observe(1, 100000, (100 + skew) * 1000);
        gun.hold(
          {
            camera,
            direction: handling.direction,
            delta: 0,
            secondsAhead: t - Math.floor(t * 60 + 1e-7) / 60,
            moving: false,
            moveX: 0,
            charging: false,
            chargeSeconds: 0,
            bodyY: 0,
            relativeRotation: rotation,
          },
          position,
          rotation,
        );
        advance((elapsed += 0.001));
      },
    };
  }
  return {
    equip,
    world,
    equipment,
    range,
    camera,
    advance,
    setEpoch: (t: number) => {
      epoch = t;
    },
  };
}

const jumps = [-3600, -20, 0.6, 20, 3600];
it.each([20, 30, 60, 144])(
  "draws the local reload from fixed ticks plus the hand preview at %i fps",
  async (fps) => {
    const { equip, world } = await timingScene();
    const wall = vi.spyOn(Date, "now");
    onTestFinished(() => wall.mockRestore());
    const { step, draw, part } = equip("kestrel", 4);
    const cues: unknown[] = [];
    world.listen(RELOAD_SCOPE, (c) => cues.push(c.action));
    const crane = part("Crane"),
      fifth = part("Chamber 5"),
      sixth = part("Chamber 6");
    let tick = -1;
    const seen = new Set<string>();
    for (let i = 0; i <= 2 * fps; i++) {
      const t = i / fps;
      while (tick < Math.floor(t * 60 + 1e-7))
        step(++tick, tick === 0 ? "reload" : undefined);
      const skew = jumps[i % jumps.length];
      wall.mockReturnValue((t + skew) * 1000);
      draw(t, skew);
      if (t > 0.3 && t < 1.4) expect(crane.rotation.z).toBeCloseTo(1.55);
      if (t >= 1.8) expect(crane.rotation.z).toBeCloseTo(0);
      if (t > 0.45 && t < 0.6 && !fifth.visible && !sixth.visible)
        seen.add("ejected");
      if (t > 0.6 && t < 1 && fifth.visible && !sixth.visible)
        seen.add("first");
      if (t > 1 && t < 1.4 && fifth.visible && sixth.visible)
        seen.add("second");
      if (t > 1.4 && crane.rotation.z > 0 && crane.rotation.z < 1.55)
        seen.add("closing");
      const angle = crane.rotation.z,
        z = fifth.position.z;
      draw(t, -skew);
      expect(crane.rotation.z).toBe(angle);
      expect(fifth.position.z).toBe(z);
    }
    expect([...seen]).toEqual(["ejected", "first", "second", "closing"]);
    expect(cues).toEqual(["eject", "single", "single", "shut"]);
  },
);

it("keeps local slide, flash, hammer, bolt and magazine on the same fractional step through clock jumps", async () => {
  const { equip } = await timingScene();
  for (const weapon of ["falcon9", "kestrel", "b36", "cmp150"] as const) {
    const { id, part, step, draw } = equip(weapon, 3);
    const firing = weapon !== "cmp150";
    step(0, firing ? "fire" : "reload");
    for (const skew of jumps) {
      draw(0.012, skew);
      expect(part("Muzzle flash").visible).toBe(firing);
      if (weapon === "kestrel")
        expect(part("Hammer").rotation.x).toBeLessThan(-0.2);
      if (weapon === "falcon9")
        expect(part("raven-slide-" + id).position.z).toBeGreaterThan(0);
    }
    for (let i = 1; i <= 27; i++) step(i);
    for (const skew of jumps) {
      draw(0.458, skew);
      expect(part("Muzzle flash").visible).toBe(false);
      if (weapon === "b36")
        expect(part("Bolt").position.z).toBeGreaterThan(0.01);
      if (weapon === "cmp150")
        expect(part("Magazine").position.y).toBeLessThan(-0.05);
    }
  }
});

it.each([-3600, 3600])(
  "joins a peer %i seconds away mid-load, then tracks shots and expires malformed or abandoned poses",
  async (skew) => {
    const { world, equipment, camera, advance, setEpoch } = await timingScene();
    const { id } = GUNS.find((g) => g.variant === "kestrel")!;
    const root = equipment.visualRefs.current[id]!;
    const mesh = (name: string) => root.getObjectByName(name)!;
    root.getWorldPosition(camera.position);
    equipment.bodyRefs.current[id]!.collider(0).setCollisionGroups(
      HELD_BALL_COLLISION_GROUPS,
    );
    equipment.ownerIds.current.set(id, 2);
    const started = 100 + skew;
    equipment.entityGameData.current.set(id, {
      ammo: 0,
      swingPhase: "loader",
      swingAt: started,
    });
    setEpoch(100.42);
    advance(0.01);
    expect(mesh("Speedloader").visible).toBe(false);
    world.clock.observe(2, started * 1000, 100000);
    advance(0.02);
    expect(mesh("Speedloader").visible).toBe(true);
    expect(mesh("Crane").rotation.z).toBeCloseTo(1.55);
    expect(mesh("Speedloader").position.z).toBeGreaterThan(
      mesh("Cylinder").position.z,
    );
    setEpoch(102);
    advance(0.03);
    expect(mesh("Speedloader").visible).toBe(false);
    expect(mesh("Crane").rotation.z).toBe(0);
    equipment.entityGameData.current.set(id, {
      ammo: 5,
      spent: 1,
      chamber: 1,
      lastFire: started + 2,
    });
    setEpoch(102.02);
    advance(0.04);
    expect(mesh("Muzzle flash").visible).toBe(true);
    expect(mesh("Hammer").rotation.x).toBeCloseTo(-0.37);
    let time = 0.04;
    for (const bad of [
      NaN,
      Infinity,
      null,
      "2",
      undefined,
      started + 10,
      started - 5,
    ]) {
      equipment.entityGameData.current.set(id, {
        ammo: 5,
        swingPhase: "single",
        swingAt: bad,
        lastFire: bad,
      });
      advance((time += 0.01));
      expect(mesh("Muzzle flash").visible).toBe(false);
      expect(mesh("Hammer").rotation.x).toBeCloseTo(0);
      expect(mesh("Crane").rotation.z).toBe(0);
      expect(mesh("Chamber 6").visible).toBe(false);
    }
  },
);

it("catches up 400 ms of loader motion without losing the release and resets to full without replay", async () => {
  const { equip, world, equipment, range } = await timingScene();
  const { step, draw, part, id } = equip("kestrel", 0);
  const actions: unknown[] = [];
  world.listen(RELOAD_SCOPE, (c) => actions.push(c.action));
  step(0, "reload");
  for (let i = 1; i <= 59; i++) step(i);
  draw(59 / 60, 20);
  expect(part("Speedloader").visible).toBe(true);
  expect(part("Speedloader").position.z).toBeGreaterThan(0.01);
  for (let i = 60; i <= 83; i++) step(i);
  draw(83 / 60, -3600);
  expect(part("Speedloader").position.x).toBeLessThan(-0.05);
  expect(equipment.entityGameData.current.get(id)?.ammo).toBe(6);
  expect(actions).toEqual(["eject", "clip"]);
  for (let i = 84; i <= 120; i++) step(i);
  draw(2, 3600);
  expect(part("Speedloader").visible).toBe(false);
  expect(part("Crane").rotation.z).toBe(0);
  expect(actions).toEqual(["eject", "clip", "shut"]);
  step(121, "fire");
  draw(121 / 60, 0);
  expect(part("Muzzle flash").visible).toBe(true);
  range.restock();
  step(122);
  draw(122 / 60, 0);
  expect(part("Muzzle flash").visible).toBe(false);
  expect(equipment.entityGameData.current.get(id)).not.toHaveProperty(
    "lastFire",
  );
});

it("doesn't replay the flash on a drop or regrab during the same discharge", async () => {
  const { equip, range, equipment, camera, advance, setEpoch } =
    await timingScene();
  const { id, part, step, draw } = equip("falcon9", 8);
  step(0, "fire");
  draw(0.005, 0);
  expect(part("Muzzle flash").visible).toBe(true);
  for (let i = 1; i <= 3; i++) step(i);
  draw(0.05, 0);
  const slide = part("raven-slide-" + id);
  const travel = slide.position.z;
  expect(travel).toBeGreaterThan(0);
  expect(part("Muzzle flash").visible).toBe(false);
  equipment.heldEntityRef.current = -1;
  equipment.visualRefs.current[id]!.getWorldPosition(camera.position);
  setEpoch(range.stepTime);
  advance(0.003);
  expect(slide.position.z).toBeCloseTo(travel);
  expect(part("Muzzle flash").visible).toBe(false);
  equipment.heldEntityRef.current = id;
  equipment.ownerVersions.current.set(id, 2);
  step(4);
  draw(4 / 60, 0);
  expect(part("Muzzle flash").visible).toBe(false);
  expect(slide.position.z).toBeGreaterThan(0);
});

it("doesn't restart a bolt already moving rearward when its owner changes", async () => {
  const { equip, equipment, world } = await timingScene();
  const { id, step, draw, part } = equip("b36", 5);
  const cues: unknown[] = [];
  world.listen(RELOAD_SCOPE, (c) => cues.push(c.action));
  step(0, "fire");
  for (let tick = 1; tick <= 27; tick++) step(tick);
  draw(0.45, 0);
  const z = part("Bolt").position.z;
  expect(z).toBeGreaterThan(0.01);
  equipment.ownerVersions.current.set(id, 2);
  step(28);
  draw(28 / 60, 0);
  expect(part("Bolt").position.z).toBeGreaterThan(z);
  for (let tick = 29; tick <= 60; tick++) step(tick);
  expect(cues).toEqual(["eject", "shut"]);
});

it("rests a fresh B-36 on the rack with its bolt shut and an empty one open", async () => {
  const { equipment, camera, advance } = await timingScene();
  const { id } = GUNS.find((g) => g.variant === "b36")!;
  const rifle = equipment.visualRefs.current[id]!;
  rifle.getWorldPosition(camera.position);
  const bolt = rifle.getObjectByName("Bolt")!;
  advance(0.01);
  expect(bolt.position.z).toBe(0);
  equipment.entityGameData.current.set(id, {
    ammo: 0,
    boltPhase: "extract",
    boltAt: NaN,
  });
  advance(0.02);
  expect(bolt.position.z).toBeCloseTo(0.123);
});

it.each(["manual", "device", "lost"])(
  "returns control after assist on %s change",
  async (why) => {
    const { equip, range, camera } = await timingScene();
    const target = range.target(0, 100).point;
    camera.position.copy(target).add(new Vector3(-1, 0, 8));
    const { step, direction, handling } = equip("falcon9", 8);
    direction.subVectors(target, camera.position).normalize();
    for (let i = 0; i < 40; i++) step(i, undefined, 0, false, true);
    expect(handling.direction.x).toBeGreaterThan(0.11);
    if (why === "lost") {
      range.shoot(camera.position, direction, 100, 101, "falcon9");
      expect(range.target(0, 101).visible).toBe(false);
      for (let i = 40; i < 80; i++) step(i, undefined, 0, false, true);
      expect(handling.direction.x).toBeLessThan(0.001);
    } else {
      direction.set(-0.15, 0, -1).normalize();
      for (let i = 40; i < 45; i++)
        step(i, undefined, -1, why === "manual", why === "manual");
      expect(handling.direction.x).toBeLessThan(-0.09);
    }
  },
);

it("does not animate a held gun from the old snapshot between reset and the next hand preview", async () => {
  const { equip, range, equipment, advance } = await timingScene();
  const { id, step, draw, part } = equip("kestrel", 4);
  step(0);
  draw(0, 0);
  range.restock();
  equipment.entityGameData.current.set(id, {
    ammo: 0,
    swingPhase: "loader",
    swingAt: 99.52,
    lastFire: 99.99,
  });
  advance(0.002);
  expect(part("Speedloader").visible).toBe(false);
  expect(part("Muzzle flash").visible).toBe(false);
});

it("does not repeat ignition when a release and reclaim fall between draws", async () => {
  const { equip, equipment } = await timingScene();
  const { id, part, step, draw } = equip("falcon9", 8);
  step(0, "fire");
  draw(0.005, 0);
  for (let i = 1; i <= 3; i++) step(i);
  draw(0.05, 0);
  expect(part("Muzzle flash").visible).toBe(false);
  equipment.ownerVersions.current.set(id, 2);
  step(4);
  draw(4 / 60, 0);
  expect(part("Muzzle flash").visible).toBe(false);
});

it("keeps the CMP follow lock through recoil and releases it when the plate breaks", async () => {
  const { equip, camera, range } = await timingScene();
  const target = range.target(0, 100).point;
  camera.position.copy(target).add(new Vector3(-1, 0, 8));
  const { direction, step, handling } = equip("cmp150", 32);
  direction.subVectors(target, camera.position).normalize();
  step(0, "secondary", -1, true, true);
  direction.set(0, 0, -1);
  for (let i = 1; i <= 40; i++) step(i, undefined, -1, false, true);
  expect(handling.direction.x).toBeGreaterThan(0.11);
  step(41, "fire", -1, false, true);
  step(42, undefined, -1, false, true);
  expect(handling.direction.y).toBeGreaterThan(0);
  expect(handling.direction.x).toBeGreaterThan(0.1);
  range.shoot(
    camera.position,
    new Vector3().subVectors(target, camera.position).normalize(),
    100,
    101,
    "cmp150",
  );
  expect(range.target(0, 101).visible).toBe(false);
  for (let i = 43; i <= 80; i++) step(i, undefined, -1, false, true);
  expect(Math.abs(handling.direction.x)).toBeLessThan(0.001);
});
