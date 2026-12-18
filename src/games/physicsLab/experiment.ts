import type Rapier from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { DROP, LAB, POOL } from "@/constants/lab";
import type { PropWorld, Model } from "@/gameplay/props/PropWorld";
import { buildWall } from "@/gameplay/props/walls";

// The experiment layout is the only part that gets rebuilt by Reset Lab.
export function buildExperiment(state: PropWorld) {
  const { rapier, world, add } = state;
  const [px, py, pz] = LAB.pivot;
  const shelfX = POOL.x + POOL.halfX + 0.44;
  const pivot = world.createRigidBody(
    rapier.RigidBodyDesc.fixed().setTranslation(...LAB.pivot),
  );
  // Stable indices are shared in impact messages. Both halves of each
  // upright give way together, leaving the load to topple under gravity.
  for (const s of [-1, 1]) {
    for (const y of [0.41, 1.23])
      add("timber", shelfX, y, -16.75 + s * 1.47, s === 1 ? "left" : "right");
  }
  add("shelf", shelfX, 1.716, -16.75);
  for (const z of [-18, -17.17, -16.34, -15.51])
    add("drum", shelfX - 0.05, 2.25, z);
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 3 - row; i++)
      add(
        "crate",
        -16,
        0.382 + 0.765 * row,
        -26.5 + (i - 1 + row * 0.5) * 0.78,
      );
  for (let i = 0; i < 3; i++) add("drum", -16, 0.456, -14 + i * 0.83);
  for (const z of [-25, -19, -15]) add("crate", POOL.x - 7, 0.382, z);
  // A single pivot keeps the mass on a genuine circular path. The
  // initial offset stores enough potential energy to breach the stack.
  const bob = add("pendulum", px + 4, py - 4, pz, "pendulum");
  world.createImpulseJoint(
    rapier.JointData.revolute({ x: 0, y: 0, z: 0 }, new Vector3(-4, 4, 0), {
      x: 0,
      y: 0,
      z: 1,
    }),
    pivot,
    bob,
    false,
  );
  for (let row = 0; row < 6; row++)
    for (let j = 0; j < 5 - (row % 2); j++)
      add(
        "brick",
        px - 1.45,
        0.214 + row * 0.427,
        pz + (j - 2 + (row % 2) * 0.5) * 0.837,
      );
  dummy(rapier, world, add, LAB.dummy, "dummy");
  add("crate", POOL.x + 2.2, -0.16, -16.5);
  add("drum", POOL.x - 3, -0.345, -19);
  buildWall(state, POOL.x + 3, -10);
  buildWall(state, POOL.x - 2.5, -30);
  dummy(rapier, world, add, DROP, "drop");
  // Loose test pieces just outside the landing zone, opposite the reset.
  add("crate", LAB.back + 5, 0.382, LAB.z - 12);
  for (const dz of [12.94, 13.72]) add("drum", LAB.back + 5, 0.456, LAB.z - dz);

  return () => world.removeRigidBody(pivot);
}

function dummy(
  rapier: typeof Rapier,
  world: Rapier.World,
  spawn: PropWorld["add"],
  [x, base, z]: [number, number, number],
  anchor: "dummy" | "drop",
) {
  // Joint coordinates are specified once in world space so the mating
  // anchors coincide even when the limb lengths differ.
  const add = (model: Model, y: number, d = 0) =>
    spawn(model, x, base + y, z + d, anchor);
  const link = (
    a: Rapier.RigidBody,
    b: Rapier.RigidBody,
    y: number,
    d = 0,
    limits?: [number, number],
  ) => {
    const local = (body: Rapier.RigidBody) =>
      new Vector3(x, base + y, z + d).sub(body.translation());
    const data = rapier.JointData;
    const joint = world.createImpulseJoint(
      limits
        ? data.revolute(local(a), local(b), { x: 0, y: 0, z: 1 })
        : data.spherical(local(a), local(b)),
      a,
      b,
      false,
    );
    if (limits)
      (joint as Rapier.RevoluteImpulseJoint).setLimits(limits[0], limits[1]);
    joint.setContactsEnabled(false);
  };
  const hip = add("hip", 1.77);
  const torso = add("torso", 2.17);
  link(hip, torso, 1.88, 0, [-0.52, 0.45]);
  link(torso, add("head", 2.63), 2.46);
  for (const side of [-1, 1]) {
    const a = 0.322 * side,
      l = 0.108 * side;
    const upper = add("arm", 2.17, a);
    link(torso, upper, 2.36, a);
    link(upper, add("arm", 1.78, a), 1.975, a, [-0.08, 2.32]);
    const thigh = add("leg", 1.43, l);
    link(hip, thigh, 1.66, l);
    link(thigh, add("leg", 0.945, l), 1.19, l, [-2.22, 0.06]);
  }
}
