import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { PropWorld } from "@/gameplay/props/PropWorld";
import { impactRef, impactTags } from "@/gameplay/impacts/impactSurface";
import { PLAYER_MASS } from "@/constants/physics";
import { rangeCast } from "@/games/firingRange/useRangeRules";
import type { Contact } from "@/games/firingRange/ballistics/ballistics";
import { CollisionSounds } from "./CollisionSounds";

beforeAll(async () => {
  await RAPIER.init();
});

function fixture() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const props = new PropWorld(RAPIER, world);
  const sounds = new CollisionSounds();
  const play = vi.fn();
  const listener = new Vector3(0, 1, 0);
  const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const surface = world.createCollider(
    RAPIER.ColliderDesc.cuboid(80, 0.25, 80).setTranslation(0, -0.25, 0),
    floor,
  );
  function step(n: number) {
    for (let i = 0; i < n; i++) {
      world.step();
      sounds.step(world, listener, PHYSICS_STEP, play);
    }
  }
  onTestFinished(() => {
    props.wood.dispose();
    world.free();
  });
  return { world, props, play, step, surface };
}

it("sounds the landing at the contact point once per body and leaves resting stacks quiet", () => {
  const { props, step, play } = fixture();
  props.add("crate", 2, 1.4, 0);
  props.add("drum", -2, 1.45, 0);
  props.add("brick", 4, 1.2, 0);
  step(150);
  const calls = play.mock.calls;
  expect(calls.map(([, sound]) => sound).sort()).toEqual([
    "drum",
    "stone",
    "timber",
  ]);
  for (const [point, , gain, pitch] of calls) {
    expect(Math.abs(point[1])).toBeLessThan(0.06);
    expect(gain).toBeGreaterThan(0.05);
    expect(gain).toBeLessThanOrEqual(1);
    expect(pitch).toBeGreaterThan(0.7);
  }
});

it.each(["concrete", "court", "rubber"] as const)(
  "keeps jump landings silent on %s while dropped props still sound",
  (finish) => {
    const { world, surface, props, step, play } = fixture();
    impactRef(finish)(surface);
    const player = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 1, 0)
        .setUserData(impactTags.player)
        .lockRotations(),
    );
    world.createCollider(
      RAPIER.ColliderDesc.capsule(0.5, 0.5).setMass(PLAYER_MASS),
      player,
    );
    step(5);
    player.setLinvel({ x: 0, y: 4.4, z: 0 }, true);
    step(65);
    expect(player.translation().y).toBeCloseTo(1, 1);
    expect(play).not.toHaveBeenCalled();
    props.add("brick", 2, 1, 0);
    step(60);
    expect(play).toHaveBeenCalledOnce();
  },
);

it("emits one thump for two moving props colliding", () => {
  const { props, step, play } = fixture();
  props.add("brick", -0.5, 2, 0).setLinvel({ x: 4, y: 0, z: 0 }, true);
  props.add("brick", 0.5, 2, 0).setLinvel({ x: -4, y: 0, z: 0 }, true);
  step(15);
  expect(play).toHaveBeenCalledOnce();
  expect(play.mock.calls[0][0][0]).toBeCloseTo(0, 1);
});

it("limits simultaneous impacts and stays quiet under a steady load", () => {
  const { props, step, play } = fixture();
  for (let i = 0; i < 16; i++) props.add("brick", i - 8, 1, 1);
  step(60);
  expect(play).toHaveBeenCalledTimes(4);
  for (let i = 0; i < 6; i++) props.add("brick", 0, 0.213 + i * 0.426, -4);
  step(30);
  play.mockClear();
  step(180);
  expect(play).not.toHaveBeenCalled();
});

it("varies dropped gun intensity without doubling basketball bounces or distant impacts", () => {
  const { world, step, play } = fixture();
  for (const [x, y] of [
    [1, 0.25],
    [3, 3],
    [48, 2],
    [5, 1],
  ]) {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, 0)
        .setUserData({ material: x === 5 ? "ball" : "gun" })
        .setCcdEnabled(true),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.02, 0.085, 0.12).setMass(0.82),
      body,
    );
  }
  step(100);
  expect(play.mock.calls.map(([, clip]) => clip)).toEqual([
    "clatter",
    "clatter",
  ]);
  expect(play.mock.calls[0][2]).toBeLessThan(play.mock.calls[1][2]);
});

it("uses the struck collider for bullet hits and bumps, with a hard default", () => {
  const { world, surface, step, props, play } = fixture();
  const cast = rangeCast(world, RAPIER);
  const contact: Contact = {};
  const down = new Vector3(0, -1, 0);
  step(1);
  for (const [finish, material] of [
    [undefined, "concrete"],
    ["stone", "stone"],
    ["obsidian", "obsidian"],
    ["court", "plywood"],
    ["rubber", "soft"],
    ["aluminum", "steel"],
    ["glass", "glass"],
  ] as const) {
    if (finish) impactRef(finish)(surface);
    cast(new Vector3(0, 2, 0), down, 5, contact);
    expect(contact.surface).toBe(material);
  }
  props.add("brick", 2, 1, 0);
  props.add("head", -2, 1, 0);
  step(1);
  cast(new Vector3(-2, 2, 0), down, 5, contact);
  expect(contact.surface).toBe("soft");
  step(90);
  expect(play.mock.calls.map(([, clip]) => clip).sort()).toEqual([
    "padded",
    "tink",
  ]);
});
