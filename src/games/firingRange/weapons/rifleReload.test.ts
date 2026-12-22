import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";
import { RangeSession } from "../RangeSession";
import { GunPose, ShotSpread } from "./gunPose";

function rifle(weapon: "dragon" | "b36") {
  const state = freshWeapon(weapon);
  const gun = {
    id: 0,
    ownerVersion: 0,
    reset: 0,
    state,
    lock: -1,
    spread: new ShotSpread(WEAPONS[weapon], new Vector3(0, 0, -1)),
    whipUntil: 0,
    bob: 0,
    movementLag: new Vector3(),
    sprint: 0,
    sprinting: false,
    time: 0,
  };
  const pose = new GunPose();
  const range = new RangeSession();
  const camera = new PerspectiveCamera(65, 16 / 9, 0.1, 2600);
  const forward = new Vector3(0, 0, -1);
  function sample(time: number, press = false) {
    gun.time = time;
    advanceWeapon(state, weapon, time, press, press);
    pose.solve(WEAPONS[weapon], gun, camera, forward, range, () => 20);
  }
  return { state, pose, camera, sample };
}

it.each(["dragon", "b36"] as const)(
  "keeps the %s muzzle in the lower part of the frame through the reload",
  (weapon) => {
    // Include the Dragon's tightest 2× view and the sprint FOV.
    const views = [
      [50, 1],
      [65, 1],
      [100, 1],
      [108, 1],
    ];
    if (weapon === "dragon") views.push([50, 2]);
    for (const [fov, zoom] of views) {
      for (const aspect of [16 / 9, 9 / 16]) {
        const { state, pose, camera, sample } = rifle(weapon);
        camera.fov = fov;
        camera.zoom = zoom;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        state.ammo = 0;
        state.bolt?.resume(state, undefined, 0);
        sample(0);
        const ready = pose.position.clone();
        const aim = pose.rotation.clone();
        const start = pose.muzzle.clone().project(camera).y;
        reloadWeapon(state, weapon, 0);
        const end = state.reloadUntil;
        const tip = new Vector3();
        // Include the pull and seat beats, where the muzzle travels farthest.
        for (let i = 12; i / 60 <= end - 0.25; i++) {
          sample(i / 60);
          tip.copy(pose.muzzle).project(camera);
          expect(Math.abs(tip.x)).toBeLessThan(0.6);
          expect(tip.y).toBeGreaterThan(-0.96);
          expect(tip.y).toBeLessThan(weapon === "b36" ? -0.4 : -0.5);
          expect(tip.y).toBeLessThan(start - 0.2);
        }
        // A small follow-through, then exactly back on aim at the deadline.
        sample(end - 0.05);
        expect(tip.copy(pose.muzzle).project(camera).y).toBeGreaterThan(start);
        sample(end);
        expect(state.reloadUntil).toBe(0);
        expect(pose.position.distanceTo(ready)).toBeLessThan(1e-6);
        expect(pose.rotation.angleTo(aim)).toBeLessThan(1e-6);
      }
    }
  },
);

it("dips once per B-36 insert and returns on the shortened clock when interrupted", () => {
  const { state, pose, camera, sample } = rifle("b36");
  state.ammo = 2;
  sample(0);
  const ready = pose.position.clone();
  reloadWeapon(state, "b36", 0);
  for (const start of [0.5, 0.9]) {
    sample(start);
    const lowered = pose.position.y;
    sample(start + 0.285, start === 0.9);
    expect(pose.position.y).toBeLessThan(lowered - 0.01);
    expect(pose.muzzle.clone().project(camera).y).toBeGreaterThan(-1);
  }
  expect(state.reloadUntil).toBeCloseTo(1.7);
  sample(1.7);
  expect(state.ammo).toBe(4);
  expect(pose.position.distanceTo(ready)).toBeLessThan(1e-6);
});

it("drives the B-36 rearward along the bore after launch and settles before extraction", () => {
  const { state, pose, sample } = rifle("b36");
  sample(0);
  const ready = pose.position.clone();
  const forward = pose.forward.clone();
  sample(1, true);
  expect(state.shots).toBe(1);
  expect(pose.position.distanceTo(ready)).toBeLessThan(1e-6);
  sample(1.006);
  expect(pose.position.distanceTo(ready)).toBeGreaterThan(0.1);
  sample(1.012);
  expect(pose.position.distanceTo(ready)).toBeCloseTo(0.115, 4);
  sample(1 + 1 / 60);
  const jump = pose.position.clone().sub(ready);
  expect(jump.dot(forward)).toBeLessThan(-0.11);
  expect(jump.cross(forward).length()).toBeLessThan(0.001);
  sample(1.1);
  expect(pose.position.distanceTo(ready)).toBeGreaterThan(0.035);
  expect(pose.position.distanceTo(ready)).toBeLessThan(0.05);
  sample(1.18);
  expect(pose.position.distanceTo(ready)).toBeLessThan(0.01);
  sample(1.22);
  expect(pose.position.distanceTo(ready)).toBeLessThan(1e-6);
});
