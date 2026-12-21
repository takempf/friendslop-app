import RAPIER from "@dimforge/rapier3d-compat";
import { InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { beforeAll, expect, it, onTestFinished } from "vitest";
import { DEBRIS_COLLISION_GROUPS, GRAVITY } from "@/constants/physics";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { impactSpray } from "./ImpactParticles";
import { StoneChunks } from "./StoneChunks";
import type { WeaponId } from "@/gameplay/equipment/weapons";

beforeAll(async () => {
  await RAPIER.init();
});

function fixture() {
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  const chunks = new StoneChunks(RAPIER, world);
  onTestFinished(() => {
    chunks.dispose();
    world.free();
  });
  function hit(
    surface: "stone" | "concrete" | "obsidian",
    weapon: WeaponId = "dragon",
    slope = 0,
  ) {
    const spray = impactSpray(
      "wall",
      [slope, 0, -1],
      [0, 0, 1],
      surface,
      weapon,
    )!;
    chunks.strike(new Vector3(0, 1.7, 0), spray);
    return chunks.getObjectByName("range:chunks:" + surface)!
      .children as InstancedMesh[];
  }
  function bodies() {
    const all: RAPIER.RigidBody[] = [];
    world.forEachRigidBody((b) => all.push(b));
    return all;
  }
  return { world, chunks, hit, bodies };
}

function instances(meshes: InstancedMesh[]) {
  return meshes.flatMap((mesh) =>
    Array.from({ length: mesh.count }, (_, i) => {
      const pose = new Matrix4();
      mesh.getMatrixAt(i, pose);
      return {
        position: new Vector3().setFromMatrixPosition(pose),
        size: pose.getMaxScaleOnAxis(),
        opacity: mesh.geometry.attributes.chunkOpacity.getX(i),
      };
    }),
  );
}

it.each(["concrete", "stone", "obsidian"] as const)(
  "tumbles %s hulls onto a thin raised platform and lets them settle",
  (surface) => {
    const { world, chunks, hit, bodies } = fixture();
    const platform = world.createCollider(
      RAPIER.ColliderDesc.cuboid(20, 0.01, 20)
        .setTranslation(0, 0.49, 0)
        .setRestitution(0.6),
    );
    const meshes = hit(surface);
    const parts = bodies();
    expect(parts).toHaveLength(6);
    expect(instances(meshes)).toHaveLength(6);
    const material = meshes[0].material as MeshStandardMaterial;
    expect(material.transparent).toBe(false);
    expect(material.roughness < 0.4).toBe(surface === "obsidian");
    expect(material.color.r < 0.1).toBe(surface === "obsidian");
    expect(material.color.r > material.color.b).toBe(surface === "concrete");
    for (const body of parts) {
      const collider = body.collider(0);
      expect(collider.shapeType()).toBe(RAPIER.ShapeType.ConvexPolyhedron);
      expect(collider.collisionGroups()).toBe(DEBRIS_COLLISION_GROUPS);
      expect(body.linvel().z).toBeGreaterThan(1);
      expect(new Vector3().copy(body.angvel()).length()).toBeGreaterThan(1);
    }
    let bounced = false;
    for (let i = 0; i < 300; i++) {
      world.step();
      chunks.step(PHYSICS_STEP);
      if (parts.some((b) => b.translation().y < 0.6 && b.linvel().y > 0.3))
        bounced = true;
    }
    chunks.draw(1);
    expect(bounced).toBe(true);
    const drawn = instances(meshes);
    for (const body of parts) {
      const center = new Vector3().copy(body.translation());
      expect(center.y).toBeGreaterThan(0.49);
      expect(center.y).toBeLessThan(0.55);
      expect(body.isSleeping()).toBe(true);
      expect(drawn.some((p) => p.position.distanceTo(center) < 0.0001)).toBe(
        true,
      );
    }
    // Even after sleeping the pieces are still supported by the scene.
    world.removeCollider(platform, true);
    for (let i = 0; i < 30; i++) {
      world.step();
      chunks.step(PHYSICS_STEP);
    }
    expect(parts.every((b) => b.translation().y < 0)).toBe(true);
  },
);

it.each([-1, 1])(
  "carries grazing strikes down the wall in direction %i",
  (side) => {
    const { world, chunks, bodies } = fixture();
    const normal = new Vector3(3, 0, 4).normalize();
    const along = new Vector3(normal.z, 0, -normal.x).multiplyScalar(side);
    const incoming = along.clone().addScaledVector(normal, -0.2);
    const spray = impactSpray(
      "graze",
      incoming.toArray(),
      normal.toArray(),
      "obsidian",
      "dragon",
    )!;
    const point = new Vector3(0, 2, 0);
    chunks.strike(point, spray);
    for (let i = 0; i < 9; i++) {
      world.step();
      chunks.step(PHYSICS_STEP);
    }
    const parts = bodies();
    expect(parts).toHaveLength(6);
    for (const body of parts) {
      const travel = new Vector3().copy(body.translation()).sub(point);
      expect(travel.dot(normal)).toBeGreaterThan(0);
      expect(travel.dot(along)).toBeGreaterThan(0.3);
      expect(travel.dot(along)).toBeGreaterThan(1.5 * travel.dot(normal));
    }
  },
);

it("scales size, collider mass and ejection speed with the weapon and strike angle", () => {
  const { hit, bodies } = fixture();
  function sample(weapon: WeaponId, slope = 0) {
    const start = bodies().length;
    const pieces = instances(hit("concrete", weapon, slope));
    // Compare the same seeded fragment even when the burst sizes differ.
    const body = bodies()[start];
    const at = new Vector3().copy(body.translation());
    const { size } = pieces.find((p) => p.position.distanceTo(at) < 0.00001)!;
    return {
      count: pieces.length - start,
      size,
      mass: body.mass(),
      speed: new Vector3().copy(body.linvel()).length(),
    };
  }
  const pistol = sample("falcon9");
  const machinePistol = sample("cmp150");
  const rifle = sample("dragon");
  const skim = sample("dragon", 5);
  expect([pistol.count, machinePistol.count, rifle.count]).toEqual([2, 3, 6]);
  expect(machinePistol.size).toBeGreaterThan(pistol.size);
  expect(machinePistol.size).toBeLessThan(rifle.size);
  expect(rifle.size).toBeGreaterThan(2 * pistol.size);
  expect(rifle.speed).toBeGreaterThan(1.65 * pistol.speed);
  expect(skim.size).toBeLessThan(rifle.size);
  for (const { size, mass } of [machinePistol, rifle, skim])
    expect(mass / pistol.mass).toBeCloseTo((size / pistol.size) ** 3, 3);
});

it("keeps the pieces for 30 seconds, fades them and releases the physics objects", () => {
  const { world, chunks, hit } = fixture();
  const meshes = hit("stone");
  chunks.step(30);
  expect(instances(meshes)[0].opacity).toBe(1);
  chunks.step(0.5);
  expect(instances(meshes)[0].opacity).toBeCloseTo(0.5);
  chunks.step(0.5);
  expect(instances(meshes)).toHaveLength(0);
  expect(meshes.every((m) => !m.visible)).toBe(true);
  expect(world.bodies.len()).toBe(0);
  expect(world.colliders.len()).toBe(0);
});

it("preserves settled transforms and fades when newer pieces fill expired slots", () => {
  const { world, chunks, hit, bodies } = fixture();
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(20, 0.1, 20).setTranslation(0, -0.1, 0),
  );
  const meshes = hit("stone");
  chunks.step(0.5);
  const same = impactSpray("wall", [0, 0, -1], [0, 0, 1], "stone", "dragon")!;
  chunks.strike(new Vector3(8, 1.7, 0), same);
  for (let i = 0; i < 300; i++) {
    world.step();
    chunks.step(PHYSICS_STEP);
  }
  chunks.step(25.6);
  const drawn = instances(meshes);
  expect(drawn).toHaveLength(6);
  for (const body of bodies()) {
    expect(body.isSleeping()).toBe(true);
    const at = new Vector3().copy(body.translation());
    const piece = drawn.find((p) => p.position.distanceTo(at) < 0.0001);
    expect(piece?.opacity).toBeCloseTo(0.4);
  }
});

it("fades oldest first and enforces a shared ceiling even for simultaneous volleys", () => {
  const { world, chunks, hit, bodies } = fixture();
  const first = hit("obsidian");
  const oldest = bodies()[0];
  for (let i = 0; i < 15; i++) hit("concrete");
  expect(world.bodies.len()).toBe(96);
  chunks.step(0.1);
  expect(instances(first)[0].opacity).toBeCloseTo(0.5);
  const newest = hit("stone");
  expect(instances(newest)[0].opacity).toBe(1);
  expect(oldest.isValid()).toBe(false);
  expect(world.bodies.len()).toBe(96);
  expect(world.colliders.len()).toBe(96);
  chunks.step(0.25);
  expect(world.bodies.len()).toBeLessThan(96);
  chunks.dispose();
  expect(world.bodies.len()).toBe(0);
  expect(world.colliders.len()).toBe(0);
});
