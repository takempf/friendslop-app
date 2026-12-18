// @vitest-environment happy-dom
import { useEffect } from "react";
import { extend } from "@react-three/fiber";
import {
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { it, expect, onTestFinished, vi } from "vitest";
import { EquipmentProvider, useEquipment } from "@/gameplay/EquipmentContext";
import { GUNS } from "@/gameplay/equipment";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { FiringRangeProvider } from "./FiringRangeProvider";
import { Guns } from "./Guns";
import { useGunBehavior } from "./useGunBehavior";
import { updateFieldOfView } from "@/components/3d/PlayerController/fieldOfView";
import { WEAPONS } from "./weapons";

extend({ ConeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial });

it("seats each model on the rack and cycles only the firing pistol's slide", async () => {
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
  for (const { id, variant, spawn } of GUNS) {
    const body = equipment.bodyRefs.current[id]!;
    const collider = body.collider(0);
    const half = collider.halfExtents();
    const center = collider.translation();
    expect(half.x * 2).toBeLessThan(0.065);
    expect(center.y - half.y).toBeCloseTo(0.919, 2);
    expect(center.z - half.z).toBeCloseTo(
      spawn[2] + WEAPONS[variant!].muzzleZ,
      4,
    );
  }
  const slide = scene.getObjectByName("falcon-slide-16") as Mesh;
  const other = scene.getObjectByName("falcon-slide-17") as Mesh;
  expect(slide.geometry).toBe(other.geometry);
  expect(slide.material).toMatchObject({ metalness: 0.96 });
  for (const start of [100, 100.14]) {
    equipment.entityGameData.current.set(16, { lastFire: start });
    const sample = (age: number) => {
      time = start + age;
      advance(0.02 + time - 100);
      expect(other.position.z).toBe(0);
      return slide.position.z;
    };
    expect(sample(0)).toBe(0);
    expect(sample(0.017)).toBeCloseTo(0.038, 4);
    expect(sample(0.033)).toBeGreaterThan(0.035);
    expect(sample(0.075)).toBeLessThan(0.02);
    expect(sample(WEAPONS.falcon9.interval)).toBe(0);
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
    expect(meshes).toHaveLength(variant === "falcon9" ? 2 : 1);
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
