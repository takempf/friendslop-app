// @vitest-environment happy-dom
import { createRef, useEffect } from "react";
import { extend } from "@react-three/fiber";
import {
  CuboidCollider,
  RigidBody,
  useRapier,
  type RapierCollider,
} from "@react-three/rapier";
import {
  AdditiveBlending,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  Quaternion,
  Raycaster,
  Vector3,
} from "three";
import { it, expect, onTestFinished, vi } from "vitest";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { GUNS, LAB_GUNS } from "@/gameplay/equipment/equipment";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { Guns } from "./Guns";
import { useGunBehavior } from "./useGunBehavior";
import { updateFieldOfView } from "@/gameplay/player/fieldOfView";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { boreY, gunModel } from "./gunModels";
import { muzzleFlash } from "./muzzleFlash";

extend({ Group, Mesh, MeshBasicMaterial, MeshStandardMaterial });

it.each(["drop", "level throw", "downward throw"])(
  "settles each gun on the basketball court after a %s",
  async (mode) => {
    let equipment!: ReturnType<typeof useEquipment>;
    let physics!: ReturnType<typeof useRapier>;
    const floor = createRef<RapierCollider>();
    function Fixture() {
      equipment = useEquipment();
      physics = useRapier();
      return (
        <>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider
              ref={floor}
              args={[10, 0.25, 30]}
              position={[0, -0.25, 0]}
              restitution={0.84}
            />
          </RigidBody>
          <Guns />
        </>
      );
    }
    const mount = await createPhysicsScene();
    const { advance } = await mount(
      <EquipmentProvider>
        <FiringRangeProvider>
          <Fixture />
        </FiringRangeProvider>
      </EquipmentProvider>,
    );
    advance(0);
    const rotation = new Quaternion().setFromAxisAngle(
      new Vector3(1, 0, 0),
      mode === "downward throw" ? -0.23 : 0,
    );
    // Match the Dragon's launch speed and lift, or release from rest.
    const velocity = new Vector3(0, 0, -13).applyQuaternion(rotation);
    velocity.y += 2.5;
    const guns = LAB_GUNS.map(({ id, variant }, i) => {
      const body = equipment.bodyRefs.current[id]!;
      body.setBodyType(physics.rapier.RigidBodyType.Dynamic, true);
      body.setTranslation({ x: (i - 1) * 4, y: 1.5, z: 0 }, true);
      body.setRotation(rotation, true);
      if (mode !== "drop") body.setLinvel(velocity, true);
      return { body, variant, landingZ: null as number | null, bounce: 0 };
    });
    for (let step = 0; step < 4 / PHYSICS_STEP; step++) {
      physics.step(PHYSICS_STEP);
      for (const gun of guns) {
        // Measure clearance under the rotating collider, so tipping onto
        // a different face doesn't count as a bounce.
        const gap =
          gun.body.collider(0).contactCollider(floor.current!, 0.1)?.distance ??
          Infinity;
        if (gap <= 0.001) gun.landingZ ??= gun.body.translation().z;
        if (gun.landingZ !== null) gun.bounce = Math.max(gun.bounce, gap);
      }
    }
    for (const { variant, landingZ, body, bounce } of guns) {
      expect(landingZ, variant).not.toBeNull();
      expect(bounce, variant).toBeLessThan(0.025);
      expect(Math.abs(landingZ! - body.translation().z), variant).toBeLessThan(
        3.5,
      );
      expect(body.isSleeping(), variant).toBe(true);
    }
  },
);

it("keeps the curved crown intact left of the port and widens the grip below the thumb", () => {
  const model = gunModel("falcon9");
  const slide = new Mesh(model.slide);
  const body = new Mesh(model.body);
  const ray = new Raycaster();
  const height = (x: number, z: number) => {
    ray.set(new Vector3(x, 0.05, z), new Vector3(0, -1, 0));
    return ray.intersectObject(slide)[0].point.y;
  };
  const peak = height(0, -0.08);
  // Nothing protrudes from the curved top, including at either old sight.
  expect(model.slide!.boundingBox!.max.y).toBeCloseTo(peak, 6);
  for (const z of [-0.121, 0.054])
    expect(height(-0.005, z)).toBeCloseTo(height(-0.005, -0.08), 6);
  expect(height(0.006, -0.08)).toBeLessThan(peak - 0.0007);
  expect(height(0.012, -0.08)).toBeLessThan(peak - 0.004);
  expect(height(-0.003, -0.029)).toBeCloseTo(peak, 3);
  expect(height(0.003, -0.029)).toBeLessThan(0.014);
  const back = (y: number) => {
    ray.set(new Vector3(0, y, 0.15), new Vector3(0, 0, -1));
    return ray.intersectObject(body)[0].point.z;
  };
  expect(back(-0.11) - back(-0.034)).toBeGreaterThan(0.03);
  expect(back(-0.11)).toBeGreaterThan(back(-0.13));
  expect(model.halfSize[0]).toBeGreaterThan(0.019);
});

it("keeps the pistol trigger guard open with a continuous inner wall", () => {
  const body = new Mesh(gunModel("falcon9").body);
  const ray = new Raycaster();
  // Look into the guard ahead of the trigger with normal back-face culling.
  ray.set(new Vector3(-0.05, -0.033, -0.015), new Vector3(1, 0, 0));
  expect(ray.intersectObject(body)).toHaveLength(0);
  for (const x of [-0.008, 0, 0.008]) {
    const inside = new Vector3(x, -0.033, -0.015);
    ray.set(inside, new Vector3(0, 0, -1));
    expect(ray.intersectObject(body)[0]?.face?.normal.z).toBeGreaterThan(0.9);
    ray.set(inside, new Vector3(0, -1, 0));
    expect(ray.intersectObject(body)[0]?.face?.normal.y).toBeGreaterThan(0.9);
  }

  // Sweep around the bend. Neither shading nor the grip texture should
  // jump when the ray crosses a triangle or passes the 45 degree mark.
  const sample = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    ray.set(
      new Vector3(0, -0.033, -0.015),
      new Vector3(0, -Math.sin(angle), -Math.cos(angle)),
    );
    return ray.intersectObject(body)[0];
  };
  let previous = sample(0);
  for (let i = 1; i <= 90; i++) {
    const current = sample(i);
    expect(current.normal!.angleTo(previous.normal!)).toBeLessThan(0.04);
    expect(current.uv!.distanceTo(previous.uv!)).toBeLessThan(0.002);
    previous = current;
  }
});

it("seats each model on the rack and cycles only the firing pistol's slide and hammer", async () => {
  let equipment!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const api = useEquipment();
    useEffect(() => {
      equipment = api;
    }, [api]);
    return <Guns />;
  }
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  let time = 100;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => time * 1000);
  onTestFinished(() => clock.mockRestore());
  advance(0);
  advance(0.02);
  for (const { id, variant, spawn, rackRotation } of GUNS) {
    const body = equipment.bodyRefs.current[id]!;
    const collider = body.collider(0);
    const half = collider.halfExtents();
    const center = collider.translation();
    expect(half.x * 2).toBeLessThan(0.065);
    expect(center.y - half.y).toBeCloseTo(0.919, 2);
    const local = new Vector3()
      .copy(center)
      .sub(new Vector3(...spawn))
      .applyQuaternion(rackRotation.clone().invert());
    expect(local.z - half.z).toBeCloseTo(WEAPONS[variant!].muzzleZ, 4);
    expect(
      new Quaternion().copy(body.rotation()).angleTo(rackRotation),
    ).toBeLessThan(0.001);
  }
  const slide = scene.getObjectByName("falcon-slide-16") as Mesh;
  const other = scene.getObjectByName("falcon-slide-17") as Mesh;
  const hammer = scene.getObjectByName("falcon-hammer-16") as Mesh;
  const idle = scene.getObjectByName("falcon-hammer-17") as Mesh;
  expect(hammer.geometry).toBe(idle.geometry);
  expect(slide.geometry).toBe(other.geometry);
  expect(slide.material).toMatchObject({ metalness: 0.96 });
  for (const start of [100, 100.14]) {
    equipment.entityGameData.current.set(16, { lastFire: start });
    const sample = (age: number) => {
      time = start + age;
      advance(0.02 + time - 100);
      expect(other.position.z).toBe(0);
      expect(idle.rotation.x).toBe(0);
      return slide.position.z;
    };
    expect(sample(0)).toBe(0);
    expect(hammer.rotation.x).toBe(0);
    expect(sample(0.017)).toBeCloseTo(0.038, 4);
    expect(hammer.rotation.x).toBeGreaterThan(1.5);
    expect(sample(0.033)).toBeGreaterThan(0.035);
    expect(sample(0.075)).toBeLessThan(0.02);
    expect(hammer.rotation.x).toBeGreaterThan(0);
    expect(hammer.rotation.x).toBeLessThan(1.5);
    expect(sample(WEAPONS.falcon9.interval)).toBe(0);
    expect(hammer.rotation.x).toBe(0);
  }
});

it("draws one distant mesh and restores the moving parts at pickup", async () => {
  let equipment!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const api = useEquipment();
    useEffect(() => {
      equipment = api;
    }, [api]);
    return <Guns />;
  }
  const mount = await createPhysicsScene();
  const { camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  advance(0);
  let time = 0;
  for (const variant of ["falcon9", "dragon"] as const) {
    const { id } = GUNS.find((gun) => gun.variant === variant)!;
    const root = equipment.visualRefs.current[id]!;
    const model = gunModel(variant);
    function visible(distance: number, held = false) {
      root.getWorldPosition(camera.position);
      camera.position.z += distance;
      equipment.heldEntityRef.current = held ? id : -1;
      advance((time += 1 / 60));
      const pieces: string[] = [];
      root.traverseVisible((o) => {
        if (o instanceof Mesh && o.material instanceof MeshStandardMaterial)
          pieces.push(o.geometry.uuid);
      });
      return pieces;
    }
    const close = [model.body, model.slide, model.hammer].flatMap((g) =>
      g ? [g.uuid] : [],
    );
    expect(visible(4)).toEqual(close);
    expect(visible(6.5)).toEqual(close);
    expect(visible(8)).toEqual([model.distant!.uuid]);
    expect(visible(6.5)).toEqual([model.distant!.uuid]);
    expect(visible(8, true)).toEqual(close);
  }
});

it("keeps the gun alone at the bottom of the view across aspect ratios, sprint and zoom", async () => {
  let equipment!: ReturnType<typeof useEquipment>;
  let behavior!: ReturnType<typeof useGunBehavior>;
  function Fixture() {
    const api = useEquipment();
    const gun = useGunBehavior();
    useEffect(() => {
      equipment = api;
      behavior = gun;
    }, [api, gun]);
    return <Guns />;
  }
  const mount = await createPhysicsScene();
  const { camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  if (!("fov" in camera)) throw new Error("Expected a perspective camera");
  camera.updateMatrixWorld();
  const position = new Vector3(),
    rotation = new Quaternion(),
    point = new Vector3();
  const variants = new Set();
  for (const { id, variant } of GUNS) {
    if (variants.has(variant)) continue;
    variants.add(variant);
    equipment.heldEntityRef.current = id;
    advance(0);
    const meshes: Mesh[] = [];
    equipment.visualRefs.current[id]!.traverseVisible((obj) => {
      if (obj instanceof Mesh) meshes.push(obj);
    });
    expect(meshes).toHaveLength({ falcon9: 3, cmp150: 4, dragon: 1 }[variant!]);
    for (const aspect of [16 / 9, 9 / 16]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      for (const mode of ["rest", "sprint", "aim"]) {
        const zoom = mode === "aim" ? behavior.aimMagnification!(id) : 1;
        updateFieldOfView(camera, 5, mode === "sprint", zoom);
        behavior.hold(
          {
            camera,
            direction: camera.getWorldDirection(new Vector3()),
            delta: 0,
            moving: false,
            moveX: 0,
            charging: false,
            chargeSeconds: 0,
            bodyY: 0,
            relativeRotation: new Quaternion(),
          },
          position,
          rotation,
        );
        let top = -Infinity,
          bottom = Infinity;
        for (const mesh of meshes) {
          const vertices = mesh.geometry.attributes.position;
          for (let i = 0; i < vertices.count; i++) {
            point
              .fromBufferAttribute(vertices, i)
              .applyMatrix4(mesh.matrix)
              .applyQuaternion(rotation)
              .add(position)
              .project(camera);
            if (Math.abs(point.x) > 1 || Math.abs(point.z) > 1) continue;
            top = Math.max(top, point.y);
            bottom = Math.min(bottom, point.y);
          }
        }
        const label = `${variant} ${aspect} ${mode}`;
        expect(top, label).toBeLessThan(-0.08);
        expect(top, label).toBeGreaterThan(-0.55);
        expect(bottom, label).toBeLessThan(-1);
      }
    }
  }
});

it("cycles and reloads only the held machine pistol, then cancels the pose on drop", async () => {
  let equipment!: ReturnType<typeof useEquipment>;
  let now = 100;
  function Fixture() {
    equipment = useEquipment();
    return <Guns />;
  }
  const mount = await createPhysicsScene();
  const { advance, camera } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider now={() => now}>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  const [held, spare] = GUNS.filter((g) => g.variant === "cmp150");
  camera.position.set(...held.spawn);
  equipment.heldEntityRef.current = held.id;
  const piece = (id: number, name: string) =>
    equipment.visualRefs.current[id]!.getObjectByName(name) as Mesh;
  const mag = piece(held.id, "Magazine"),
    adjacent = piece(spare.id, "Magazine");
  expect(mag.geometry).toBe(adjacent.geometry);
  const bolt = piece(held.id, "Bolt"),
    trigger = piece(held.id, "Trigger");
  equipment.entityGameData.current.set(held.id, { lastFire: now });
  advance(0);
  now += 0.017;
  advance(0.017);
  expect(bolt.position.z).toBeCloseTo(0.022, 5);
  expect(trigger.rotation.x).toBeLessThan(-0.2);
  expect(piece(spare.id, "Bolt").position.z).toBe(0);
  const duration = WEAPONS.cmp150.reloadSeconds;
  for (const [start, drop] of [
    [101, false],
    [103, true],
  ] as const) {
    equipment.entityGameData.current.set(held.id, { reloadAt: start });
    now = start + 0.35 * duration;
    advance(now - 100);
    expect(mag.position.y).toBeCloseTo(-0.192, 4);
    expect(mag.position.z).toBeCloseTo(-0.355 * mag.position.y, 5);
    expect(adjacent.position.length()).toBe(0);
    expect(bolt.position.z).toBe(0);
    expect(trigger.rotation.x).toBeCloseTo(0, 6);
    if (drop) equipment.heldEntityRef.current = -1;
    now = start + (drop ? 0.36 : 0.58) * duration;
    advance(now - 100);
    expect(mag.position.length()).toBeCloseTo(0, 6);
  }
});

it("lights the held muzzle and the nearest simultaneous shot, then fades both lights to zero", async () => {
  let equipment!: ReturnType<typeof useEquipment>;
  let now = 100;
  function Fixture() {
    equipment = useEquipment();
    return <Guns />;
  }
  const mount = await createPhysicsScene();
  const { scene, camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider now={() => now}>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  advance(0);
  const lights = scene.getObjectsByProperty(
    "isPointLight",
    true,
  ) as PointLight[];
  expect(lights).toHaveLength(2);
  for (const light of lights) {
    expect(light.intensity).toBe(0);
    expect(light.castShadow).toBe(false);
    expect(light.distance).toBeGreaterThan(0);
  }
  const [near, other] = GUNS;
  const held = LAB_GUNS[1];
  camera.position.set(...near.spawn);
  equipment.heldEntityRef.current = held.id;
  for (const gun of [near, other, held])
    equipment.entityGameData.current.set(gun.id, { lastFire: now });
  advance(0.01);
  for (const gun of [near, held]) {
    const muzzle = equipment.visualRefs.current[gun.id]!.getObjectByName(
      "Muzzle flash",
    )!.getWorldPosition(new Vector3());
    const light = lights.find((l) => l.position.distanceTo(muzzle) < 0.1)!;
    expect(light.intensity).toBeGreaterThan(0);
    expect(light.color.r).toBeGreaterThan(light.color.b);
  }
  const peaks = lights.map((light) => light.intensity);
  now += 0.02;
  advance(0.03);
  lights.forEach((light, i) => {
    expect(light.intensity).toBeGreaterThan(0);
    expect(light.intensity).toBeLessThan(peaks[i]);
  });
  now += 0.03;
  advance(0.06);
  for (const light of lights) {
    expect(light.parent).not.toBeNull();
    expect(light.visible).toBe(true);
    expect(light.intensity).toBe(0);
  }
});

it.each(["falcon9", "dragon", "cmp150"] as const)(
  "keeps the %s flash at the bore, fading between shots and showing late arrivals once",
  (weapon) => {
    const { mesh, update } = muzzleFlash(weapon);
    onTestFinished(() => mesh.material.dispose());
    expect(mesh.position.toArray()).toEqual([
      0,
      boreY,
      WEAPONS[weapon].muzzleZ,
    ]);
    expect(mesh.material).toMatchObject({
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    const { phase, seed } = mesh.material.uniforms;
    expect(update(100, -0.01)).toBe(0);
    expect(mesh.visible).toBe(false);
    const peak = update(100, 0);
    expect(peak).toBeGreaterThan(0);
    const first = seed.value;
    expect(mesh.visible).toBe(true);
    expect(phase.value).toBe(0);
    update(100, 0.022);
    expect(phase.value).toBeCloseTo(0.5);
    expect(seed.value).toBe(first);
    update(100, 0.05);
    expect(mesh.visible).toBe(false);
    expect(update(101, 0.06)).toBe(peak);
    expect(mesh.visible).toBe(true);
    expect(seed.value).not.toBe(first);
    update(101, 0.07);
    expect(mesh.visible).toBe(false);
    expect(update(102, 0.4)).toBe(0);
    expect(mesh.visible).toBe(false);
  },
);
