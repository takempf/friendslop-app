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
import { releaseTicks } from "./brassMotion";
import { SWING } from "@/gameplay/equipment/revolver";
import {
  BRASS_SCOPE,
  RELOAD_SCOPE,
  SHOT_SCOPE,
} from "@/gameplay/impacts/events";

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
      position,
      rotation,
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
      capture() {
        gun.hold(
          {
            camera,
            direction: handling.direction,
            delta: PHYSICS_STEP,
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
        gun.heldStep?.(camera, position, rotation);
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

it.each([true, false])(
  "keeps every reload steady across terminal hover (manual %s)",
  async (manual) => {
    const { equip, equipment } = await timingScene();
    const panel = {
      face: new Mesh(),
      width: 1,
      height: 1,
      buttonAt: () => null,
    };
    for (const weapon of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]) {
      function reload(hover: boolean) {
        const g = equip(weapon, 0);
        equipment.ownerVersions.current.set(g.id, hover ? 2 : 1);
        equipment.screens.hovered = null;
        const samples: number[] = [];
        for (
          let i = 0;
          i < Math.ceil(WEAPONS[weapon].reloadSeconds / PHYSICS_STEP);
          i++
        ) {
          if (i === 2 && hover) equipment.screens.hovered = panel;
          g.step(i, i === 0 ? "reload" : undefined, -1, manual, !manual);
          g.capture();
          samples.push(...g.position.toArray(), ...g.rotation.toArray());
        }
        return samples;
      }
      const normal = reload(false);
      expect(reload(true), weapon).toEqual(normal);
    }
  },
);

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
    for (let i = 0; i <= 4 * fps; i++) {
      const t = i / fps;
      while (tick < Math.floor(t * 60 + 1e-7))
        step(++tick, tick === 0 ? "reload" : undefined);
      const skew = jumps[i % jumps.length];
      wall.mockReturnValue((t + skew) * 1000);
      draw(t, skew);
      if (tick >= 38 && tick < 136) expect(crane.rotation.z).toBeCloseTo(1.55);
      if (tick >= 151) expect(crane.rotation.z).toBeCloseTo(0);
      if (tick >= 52 && tick < 64 && !fifth.visible && !sixth.visible)
        seen.add("ejected");
      if (tick >= 64 && tick < 100 && fifth.visible && !sixth.visible)
        seen.add("first");
      if (tick >= 100 && tick < 136 && fifth.visible && sixth.visible)
        seen.add("second");
      if (tick >= 136 && crane.rotation.z > 0 && crane.rotation.z < 1.55)
        seen.add("closing");
      const angle = crane.rotation.z,
        z = fifth.position.z;
      draw(t, -skew);
      expect(crane.rotation.z).toBe(angle);
      expect(fifth.position.z).toBe(z);
    }
    expect([...seen]).toEqual(["ejected", "first", "second", "closing"]);
    expect(cues).toEqual([
      "pop",
      "eject",
      "single",
      "single",
      "shut",
      ...Array(6).fill("spin"),
    ]);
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

it.each([30, 60, 144])(
  "emits the loader and detent cues once at %i Hz through a 400 ms hitch",
  async (fps) => {
    const { equip, world, equipment, range } = await timingScene();
    const { step, draw, part, id } = equip("kestrel", 0);
    const actions: unknown[] = [];
    let tick = -1;
    world.listen(RELOAD_SCOPE, (c) => actions.push([tick, c.action]));
    let aligned = false,
      leaving = false;
    for (let frame = 0; frame <= fps * 3.75; frame++) {
      const t = frame / fps;
      if (t > 1.5 && t < 1.9) continue;
      while (tick < Math.floor(t * 60 + 1e-7))
        step(++tick, tick === 0 ? "reload" : undefined);
      draw(t, jumps[frame % jumps.length]);
      if (tick === 52) {
        const guide = range.ejectors.get(range.myId)!;
        expect(guide.group.getObjectByName("Cylinder")).toBe(part("Cylinder"));
        expect(guide.age).toBeCloseTo(t - 52 / 60, 6);
      }
      const loader = part("Speedloader");
      if (tick === 90) aligned = loader.visible && loader.position.z > 0.01;
      if (tick === 132) leaving = loader.visible && loader.position.x < -0.05;
    }
    expect(aligned && leaving).toBe(true);
    expect(equipment.entityGameData.current.get(id)?.ammo).toBe(6);
    expect(part("Speedloader").visible).toBe(false);
    expect(part("Crane").rotation.z).toBe(0);
    expect(actions).toEqual([
      [30, "pop"],
      [52, "eject"],
      [112, "clip"],
      [153, "shut"],
      ...[171, 175, 180, 186, 194, 204].map((i) => [i, "spin"]),
    ]);
    step(226, "fire");
    draw(226 / 60, 0);
    expect(part("Muzzle flash").visible).toBe(true);
    range.restock();
    step(227);
    draw(227 / 60, 0);
    expect(part("Muzzle flash").visible).toBe(false);
    expect(equipment.entityGameData.current.get(id)).not.toHaveProperty(
      "lastFire",
    );
  },
);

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

it("a Raven casing carries the tangent of a left turn even when the player is stationary", async () => {
  const { camera, equip, world } = await timingScene();
  const gun = equip("falcon9", 8);
  let velocity: number[] = [];
  world.listen(SHOT_SCOPE, (cue) => {
    velocity = cue.shooterVelocity as number[];
  });
  for (let tick = 0; tick <= 12; tick++) {
    camera.rotation.y = ((tick - 12) * Math.PI) / 60;
    camera.getWorldDirection(gun.direction);
    gun.step(tick, tick === 12 ? "fire" : undefined);
    gun.capture();
    gun.draw(tick / 60, 0);
  }
  expect(velocity[0]).toBeLessThan(-0.65);
});

it.each([30, 60, 144])(
  "uses the turn at detachment, even if it reverses on the next tick at %i Hz",
  async (fps) => {
    const { camera, equip, world } = await timingScene();
    const gun = equip("kestrel", 0);
    const eject = Math.round((SWING.open + SWING.eject) / PHYSICS_STEP);
    const release = eject + releaseTicks;
    let id: unknown;
    world.listen(RELOAD_SCOPE, (cue) => {
      if (cue.action === "eject") id = cue.id;
    });
    const released = vi.fn();
    world.listen(BRASS_SCOPE, released);
    let tick = 0;
    for (let frame = 0; frame < fps * 1.3; frame++) {
      const t = frame / fps;
      while (tick * PHYSICS_STEP <= t + 1e-8) {
        camera.rotation.y =
          -Math.min(releaseTicks, Math.abs(tick - release)) *
          Math.PI *
          PHYSICS_STEP;
        camera.getWorldDirection(gun.direction);
        gun.step(tick, tick === 0 ? "reload" : undefined);
        gun.capture();
        tick++;
      }
      gun.draw(t, 0);
    }
    expect(id).toBeDefined();
    expect(released).toHaveBeenCalledOnce();
    const [cue] = released.mock.calls[0];
    expect(cue.id).toBe(id);
    expect(cue.time).toBeCloseTo(100 + release * PHYSICS_STEP, 7);
    expect(cue.shooterVelocity[0]).toBeLessThan(-0.8);
    expect(cue.angularVelocity[1]).toBeGreaterThan(2);
  },
);
