import RAPIER from "@dimforge/rapier3d-compat";
import { Euler, Quaternion, Vector3 } from "three";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { BALL_RADIUS, RACK_Z } from "@/constants/basketball";
import { gunModel } from "@/games/firingRange/weapons/gunModels";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { ballRack } from "@/world/summit/fixtures/ballRack";
import { HeldClearance } from "./HeldClearance";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { PropWorld } from "@/gameplay/props/PropWorld";

let world: RAPIER.World, body: RAPIER.RigidBody, clearance: HeldClearance;
const eye = new Vector3(0, 1.83, 0);
const identity = new Quaternion();
const shape = RAPIER.ColliderDesc;
beforeAll(() => RAPIER.init());
beforeEach(() => {
  world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  clearance = new HeldClearance(RAPIER, world);
});
afterEach(() => world.free());

it("eases out from thin cover at the same rate with or without fractional frames", () => {
  const wall = world.createCollider(
    shape.cuboid(2, 2, 0.005).setTranslation(0, 1, -0.505),
  );
  world.createCollider(
    shape.cuboid(2, 2, 0.005).setTranslation(0, 1, -0.25).setSensor(true),
  );
  world.createCollider(shape.ball(BALL_RADIUS), body);
  world.step();
  function sample(delta: number, ahead = 0) {
    const target = new Vector3(0, 1.48, -0.79);
    clearance.constrain(body, eye, target, identity, delta, ahead, identity);
    return -target.z;
  }
  const limited = sample(PHYSICS_STEP);
  expect(limited).toBeGreaterThan(0.34);
  expect(limited + BALL_RADIUS).toBeLessThan(0.5);
  wall.setEnabled(false);
  world.step();
  const mid = sample(0, PHYSICS_STEP / 2);
  expect(mid).toBeGreaterThan(limited);
  for (let i = 0; i < 5; i++) expect(sample(0, PHYSICS_STEP / 2)).toEqual(mid);
  expect(sample(0)).toBeCloseTo(limited, 6);
  const full = sample(PHYSICS_STEP);
  expect(full).toBeGreaterThan(mid);
  expect(full).toBeLessThan(0.6);
  for (let i = 0; i < 30; i++) sample(PHYSICS_STEP);
  expect(sample(0)).toBeCloseTo(0.79, 3);
  // A turn into a wall with no simulation tick still constrains the visual.
  wall.setEnabled(true);
  world.step();
  expect(sample(0)).toBeCloseTo(limited, 6);
});

it.each(["falcon9", "cmp150", "dragon"] as const)(
  "keeps the full angled %s on the near side of cover",
  (weapon) => {
    const model = gunModel(weapon);
    const half = new Vector3(...model.halfSize);
    world.createCollider(
      shape.cuboid(...model.halfSize).setTranslation(...model.center),
      body,
    );
    // Thin counter below eye level. A straight ray from the eye would miss.
    const face = -(weapon === "falcon9" ? 0.36 : 0.52);
    world.createCollider(
      shape.cuboid(2, 0.85, 0.008).setTranslation(0, 0.85, face - 0.008),
    );
    world.step();
    const rotation = new Quaternion().setFromEuler(
      new Euler(-0.23, 0.17, 0.22),
    );
    const target = eye.clone().add(new Vector3(...WEAPONS[weapon].hold));
    const farthest = (point: Vector3) => {
      let z = Infinity;
      for (const x of [-half.x, half.x])
        for (const y of [-half.y, half.y])
          for (const depth of [-half.z, half.z])
            z = Math.min(
              z,
              new Vector3(x, y, depth)
                .add(new Vector3(...model.center))
                .applyQuaternion(rotation)
                .add(point).z,
            );
      return z;
    };
    expect(farthest(target)).toBeLessThan(face);
    clearance.constrain(body, eye, target, rotation, PHYSICS_STEP, 0, identity);
    expect(target.x).toBeGreaterThan(0.09);
    expect(farthest(target)).toBeGreaterThan(face);
    expect(farthest(target)).toBeLessThan(face + 0.12);
    model.body.dispose();
    model.slide?.dispose();
    model.hammer?.dispose();
  },
);

it("stops a downward hold on the actual recessed rack mesh", () => {
  const rack = ballRack(0);
  const surface = world.createCollider(
    shape.trimesh(
      new Float32Array(rack.attributes.position.array),
      new Uint32Array(rack.index!.array),
    ),
  );
  rack.dispose();
  world.createCollider(shape.ball(BALL_RADIUS), body);
  world.step();
  const target = new Vector3(0, 0.76, RACK_Z);
  clearance.constrain(
    body,
    new Vector3(0, 1.83, RACK_Z + 0.7),
    target,
    identity,
    PHYSICS_STEP,
  );
  // This trajectory catches the rounded front lip, below the flat top.
  expect(target.y).toBeGreaterThan(1.05);
  expect(target.z).toBeGreaterThan(RACK_Z + 0.29);
  expect(target.z).toBeLessThan(RACK_Z + 0.35);
  expect(
    surface.intersectsShape(body.collider(0).shape, target, identity),
  ).toBe(false);
});

it("handles compound prop colliders, including a missing crate face", () => {
  const props = new PropWorld(RAPIER, world);
  props.add("crate", 0, 1, 0);
  const crate = props.parts[0].body;
  const wall = world.createCollider(
    shape.cuboid(0.01, 3, 3).setTranslation(1.51, 1, 0),
  );
  world.step();
  const rot = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.56);
  for (let i = 0; i < 2; i++) {
    const target = new Vector3(2.35, 1.83, 0);
    clearance.constrain(crate, eye, target, rot, PHYSICS_STEP);
    expect(target.x).toBeLessThan(1.1);
    expect(target.x).toBeGreaterThan(0.8);
    crate.setTranslation(target, true);
    crate.setRotation(rot, true);
    world.propagateModifiedBodyPositionsToColliders();
    for (let j = 0; j < crate.numColliders(); j++)
      expect(wall.contactCollider(crate.collider(j), 0)).toBeNull();
    world.removeCollider(crate.collider(0), true);
  }
  props.wood.dispose();
});
