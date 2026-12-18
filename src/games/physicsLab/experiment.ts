import { Vector3 } from "three";
import { DROP, LAB, POOL } from "@/constants/lab";
import type { PropWorld } from "@/gameplay/props/PropWorld";
import { buildRagdoll } from "@/gameplay/props/ragdoll";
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
  buildRagdoll(state, LAB.dummy, "dummy");
  add("crate", POOL.x + 2.2, -0.16, -16.5);
  add("drum", POOL.x - 3, -0.345, -19);
  buildWall(state, POOL.x + 3, -10);
  buildWall(state, POOL.x - 2.5, -30);
  buildRagdoll(state, DROP, "drop");
  // Loose test pieces just outside the landing zone, opposite the reset.
  add("crate", LAB.back + 5, 0.382, LAB.z - 12);
  for (const dz of [12.94, 13.72]) add("drum", LAB.back + 5, 0.456, LAB.z - dz);

  return () => world.removeRigidBody(pivot);
}
