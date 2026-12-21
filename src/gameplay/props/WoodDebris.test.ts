import RAPIER from "@dimforge/rapier3d-compat";
import { Group, InstancedMesh, Matrix4, Vector3 } from "three";
import { beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { gameConfig } from "@/config";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { crateFaces } from "./crate";
import { FractureMesh } from "./FractureMesh";
import { WoodDebris } from "./WoodDebris";

beforeAll(async () => {
  await RAPIER.init();
});

function fixture() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const source = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const debris = new WoodDebris(RAPIER, world);
  onTestFinished(() => {
    debris.dispose();
    world.free();
  });
  function split(id: number, incoming = new Vector3(0, 0, -1)) {
    source.setTranslation(new Vector3(id * 10, 2, 0), false);
    debris.break(
      id,
      source,
      crateFaces[0],
      id,
      new Vector3(0.14, 0.09, 0.38),
      incoming,
      6,
    );
    debris.draw(1, PHYSICS_STEP);
    return debris.group.children.at(-2) as FractureMesh;
  }
  function bodies() {
    const parts: RAPIER.RigidBody[] = [];
    world.forEachRigidBody((b) => {
      if (b.numColliders()) parts.push(b);
    });
    return parts;
  }
  return { world, debris, split, bodies };
}

it("sends a few long splinters past the short sprays along a reflected shot", () => {
  const effects = gameConfig.effects;
  gameConfig.effects = "high";
  onTestFinished(() => {
    gameConfig.effects = effects;
  });
  const { debris, split } = fixture();
  split(1, new Vector3(1, 0, -1));
  debris.step(PHYSICS_STEP);
  debris.draw(1, PHYSICS_STEP);
  const flakes = debris.group.children.at(-1) as InstancedMesh;
  const pose = new Matrix4();
  const hit = new Vector3(10.14, 2.09, 0.38);
  const reflected = new Vector3(1, 0, 1).normalize();
  expect(flakes.count).toBe(14);
  const distances = [];
  for (let i = 0; i < flakes.count; i++) {
    flakes.getMatrixAt(i, pose);
    const travel = new Vector3().setFromMatrixPosition(pose).sub(hit);
    distances.push(travel.length());
    expect(travel.normalize().dot(reflected)).toBeGreaterThan(0.96);
  }
  expect(Math.max(...distances)).toBeGreaterThan(3 * Math.min(...distances));
});

it("warms invisible draws and reuses a split without stale contacts or poses", () => {
  const { world, debris, split, bodies } = fixture();
  const group = new Group();
  debris.prewarm(group);
  expect(world.bodies.len()).toBe(1);
  const [boards, flakes] = group.children;
  const geometry = (boards as FractureMesh).geometry;
  expect(geometry.drawRange.count).toBe(3);
  expect(geometry.attributes.position.array.slice(0, 9)).toEqual(
    new Float32Array(9),
  );
  expect((flakes as InstancedMesh).count).toBe(1);
  const first = split(1);
  expect(first).toBe(boards);
  expect(group.children).toHaveLength(0);
  const buffer = first.geometry;
  const initial = bodies();
  for (const body of initial) {
    expect(body.isCcdEnabled()).toBe(false);
    expect(body.softCcdPrediction()).toBeCloseTo(0.05);
  }
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      world.step();
      debris.step(PHYSICS_STEP);
    }
  };
  step(280);
  const second = split(2);
  expect(second).not.toBe(first);
  step(20);
  expect(debris.group.children).toEqual([second, expect.any(InstancedMesh)]);
  expect(bodies()).toHaveLength(initial.length);
  const third = split(3);
  expect(third).toBe(first);
  expect(third.geometry).toBe(buffer);
  expect(third.geometry.drawRange.count).toBeGreaterThan(0);
  expect(debris.group.children.at(-1)).toBe(flakes);
  expect(initial.reduce((n, body) => n + body.mass(), 0)).toBeCloseTo(3);
  for (const [i, body] of initial.entries()) {
    expect(body.isEnabled()).toBe(true);
    expect(body.numColliders()).toBe(1);
    expect(body.translation().x).toBeGreaterThan(29);
    expect(third.poses[i].elements[12]).toBeGreaterThan(29);
  }
  step(1);
  expect(debris.movingFragments).toBe(initial.length * 2);
  debris.clearFrom(3);
  expect(debris.group.children[0]).toBe(second);
  step(279);
  expect(debris.group.children).toHaveLength(0);
  expect(world.bodies.len()).toBe(1);
  expect(world.colliders.len()).toBe(0);
});

it("keeps fallen chips on the floor with predictive contacts", () => {
  const { world, debris, split, bodies } = fixture();
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(25, 0.1, 25).setTranslation(10, -0.1, 0),
  );
  split(1);
  const fragments = bodies();
  expect(fragments.length).toBeGreaterThan(0);
  for (let i = 0; i < 240; i++) {
    world.step();
    debris.step(PHYSICS_STEP);
  }
  for (const p of fragments) {
    expect(p.translation().y).toBeGreaterThan(0);
    expect(p.translation().y).toBeLessThan(0.5);
  }
});

it("writes the last sleeping pose once and resumes on wake", () => {
  const { debris, split, bodies } = fixture();
  const mesh = split(1);
  const parts = bodies();
  const update = vi.spyOn(mesh.poses[0], "compose");
  for (const part of parts) {
    part.setTranslation(new Vector3(3, 1, 5), false);
    part.sleep();
  }
  debris.step(PHYSICS_STEP);
  debris.step(PHYSICS_STEP);
  debris.draw(0.1, PHYSICS_STEP);
  expect(debris.movingFragments).toBe(0);
  expect(mesh.poses[0].elements[12]).toBe(3);
  debris.draw(1, PHYSICS_STEP);
  expect(update).toHaveBeenCalledTimes(1);
  for (const part of parts) part.setTranslation(new Vector3(5, 1, 5), true);
  debris.step(PHYSICS_STEP);
  debris.draw(0.5, PHYSICS_STEP);
  expect(mesh.poses[0].elements[12]).toBe(4);
  expect(update).toHaveBeenCalledTimes(2);
  expect(
    mesh.geometry.boundingSphere!.containsPoint(new Vector3(4, 1, 5)),
  ).toBe(true);
});
