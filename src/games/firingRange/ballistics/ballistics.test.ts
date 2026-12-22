import { PerspectiveCamera, Vector3 } from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { RANGE, TARGETS } from "@/constants/range";
import { GRAVITY } from "@/constants/physics";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { HeldAim } from "@/gameplay/equipment/HeldAim";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { GunPose, leadTarget } from "@/games/firingRange/weapons/gunPose";
import { IMPACT_SCOPE, SHOT_SCOPE } from "@/gameplay/impacts/events";
import { RangeSession } from "@/games/firingRange/RangeSession";
import { RANGE_SCOPE, TARGET_HP } from "@/games/firingRange/trials/trials";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import type { Cast } from "./ballistics";

const eye = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 2);
const muzzle = eye.clone().setZ(eye.z - 0.75);
const forward = new Vector3(0, 0, -1);
const clear: Cast = () => undefined;

function setup() {
  const doc = new Y.Doc();
  onTestFinished(() => doc.destroy());
  const world = new SharedWorld(doc);
  const range = new RangeSession();
  range.attach(world, 1, "Player");
  range.setConnected([1]);
  const shots = vi.fn(),
    impacts = vi.fn();
  world.listen(SHOT_SCOPE, shots);
  world.listen(IMPACT_SCOPE, impacts);
  return { range, shots, impacts };
}

it("sweeps through every tick, stops at thin cover and never credits the face behind it", () => {
  const { range, shots, impacts } = setup();
  range.start("dragon", 0, 0, eye);
  range.update(4, eye, "dragon");
  const z = -46.25;
  const wall: Cast = (origin, direction, limit) => {
    const t = (z - origin.z) / direction.z;
    return t >= 0 && t <= limit ? t : undefined;
  };
  for (let i = 0; i < 2; i++)
    range.launch("dragon", "same", eye, muzzle, forward, wall);
  expect(range.mine?.shots).toBe(1);
  expect(shots).toHaveBeenCalledTimes(1);
  range.advanceBullets(4.01, wall);
  expect(impacts).not.toHaveBeenCalled();
  range.advanceBullets(4.2, wall);
  range.advanceBullets(5, wall);
  expect(impacts).toHaveBeenCalledTimes(1);
  const impact = impacts.mock.calls[0][0];
  expect(impact.id).toBe(shots.mock.calls[0][0].id);
  expect(impact.to[2]).toBeCloseTo(z, 6);
  expect(impact.to[1]).toBeLessThan(muzzle.y);
  const tangent = new Vector3(
    0,
    GRAVITY * (impact.time - 4),
    -WEAPONS.dragon.speed,
  ).normalize();
  expect(new Vector3(...impact.incoming).distanceTo(tangent)).toBeLessThan(
    1e-8,
  );
  expect(impact.time).toBeCloseTo(4 + (muzzle.z - z) / WEAPONS.dragon.speed, 6);
  expect(range.mine?.hits).toBe(0);
});

it("reaches the backstop beyond the 100 m signs from the firing line", () => {
  const { range, impacts } = setup();
  const start = new Vector3(RANGE.x, 1.8, RANGE.firingLine + 2);
  const z = RANGE.back + 0.8;
  const backstop: Cast = (origin, direction, limit) => {
    const distance = (z - origin.z) / direction.z;
    return distance >= 0 && distance <= limit ? distance : undefined;
  };
  range.update(4, start, "dragon");
  range.launch(
    "dragon",
    "long",
    start,
    start.clone().addScaledVector(forward, 0.75),
    forward,
    backstop,
  );
  range.advanceBullets(5, backstop);
  expect(impacts).toHaveBeenCalledTimes(1);
  expect(impacts.mock.calls[0][0].to[2]).toBeCloseTo(z);
});

it("locates close cover with the barrel probe and uses the bore angle for the impact", () => {
  const { range, impacts } = setup();
  range.update(4, eye, "falcon9");
  const offset = muzzle.clone().add(new Vector3(0.12, -0.15, 0));
  range.launch("falcon9", "shot", eye, offset, forward, () => 0.2);
  range.advanceBullets(5, clear);
  expect(impacts).toHaveBeenCalledTimes(1);
  const impact = impacts.mock.calls[0][0];
  expect(new Vector3(...impact.to).distanceTo(eye)).toBeCloseTo(0.2);
  expect(impact.incoming).toEqual(forward.toArray());
  expect(range.target(0, 5).visible).toBe(true);
});

it("continues in free practice after a drop and never carries damage into a new trial", () => {
  const { range } = setup();
  range.update(4, eye, "falcon9");
  range.launch("falcon9", "one", eye, muzzle.clone().setY(2.1), forward, clear);
  range.update(4.01, eye, undefined);
  range.advanceBullets(4.01, clear);
  expect(range.target(0, 4.01).visible).toBe(true);
  range.advanceBullets(4.09, clear);
  expect(range.target(0, 4.09)).toMatchObject({
    visible: true,
    damage: 2,
    holes: [expect.objectContaining({ x: 0 })],
  });
  range.update(5, eye, "falcon9");
  range.launch("falcon9", "two", eye, muzzle, forward, clear);
  range.start("falcon9", 0, 2, eye);
  range.advanceBullets(5.15, clear);
  expect(range.mine).toMatchObject({ shots: 0, hits: 0, score: 0 });
});

it.each([
  [0, 3],
  [2, 3],
  [2, 28],
])(
  "leads the off-centre mode %i target %i with a gravity arc and cannot steer the round after firing",
  (mode, index) => {
    const { range, impacts, shots } = setup();
    const view = new PerspectiveCamera(70, 16 / 9);
    view.position.set(RANGE.x, 1.8, eye.z);
    view.rotation.set(-0.04, 0.2, 0);
    view.updateMatrixWorld();
    range.start("falcon9", mode, 0, view.position);
    if (index === 28) {
      // Start on the last wave at 90 m, over half a second of flight away.
      const trial = range.mine!;
      range.world!.setRecord(RANGE_SCOPE, trial.owner, {
        ...trial,
        destroyed: 25,
        damage: trial.damage.slice().fill(TARGET_HP, 0, 25),
      });
    }
    const aim = new HeldAim();
    aim.reset(WEAPONS.falcon9, view.quaternion);
    const goal = new Vector3();
    for (let tick = 1; tick <= 60; tick++) {
      range.update(4 + tick * PHYSICS_STEP, view.position, "falcon9");
      leadTarget(
        WEAPONS.falcon9,
        range,
        index,
        view.position,
        aim.trackingDelay,
        goal,
      );
      aim.advance(goal, PHYSICS_STEP);
    }
    const pose = new GunPose();
    pose.solve(WEAPONS.falcon9, null, view, aim.direction, range, clear);
    range.launch(
      "falcon9",
      "test",
      view.position,
      pose.muzzle,
      pose.forward,
      clear,
    );
    pose.solve(WEAPONS.falcon9, null, view, forward, range, clear);
    range.advanceBullets(5.1, clear);
    expect(range.mine?.score).toBe(0);
    range.advanceBullets(5.6, clear);
    expect(range.mine).toMatchObject({ shots: 1, hits: 1, score: 20 });
    expect(range.mine?.damage[index]).toBe(4);
    const { time, to } = impacts.mock.calls[0][0];
    expect(
      new Vector3().fromArray(to).distanceTo(range.target(index, time).point),
    ).toBeLessThan(0.02);
    const { from, velocity } = shots.mock.calls[0][0];
    expect(from[1] + velocity[1] * (time - 5) - to[1]).toBeCloseTo(
      4.905 * (time - 5) ** 2,
      3,
    );
  },
);
