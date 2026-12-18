import { Quaternion, Vector3 } from "three";
import { BARREL_RAMP, DROP_SLOTS, LAB, PEGS, POOL } from "@/constants/lab";
import { props, type PropWorld } from "@/gameplay/props/PropWorld";
import { buildRagdoll } from "@/gameplay/props/ragdoll";
import { buildWall, wallSheets } from "@/gameplay/props/walls";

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
  // Keep the centre rig and the existing props in their original ID slots.
  const [center, ...additional] = DROP_SLOTS;
  buildRagdoll(state, center.position, center.anchor);
  // Loose test pieces just outside the landing zone, opposite the reset.
  add("crate", LAB.back + 5, 0.382, LAB.z - 12);
  for (const dz of [12.94, 13.72]) add("drum", LAB.back + 5, 0.456, LAB.z - dz);
  buildBarrelRamp(state);
  for (const { position, anchor } of additional)
    buildRagdoll(state, position, anchor);

  return () => world.removeRigidBody(pivot);
}

function buildBarrelRamp(state: PropWorld) {
  const { world, rapier } = state;
  const { angle, lip, height, depth, pitch, sections, barrels } = BARREL_RAMP;
  const along = new Vector3(1, 0, 0);
  const slope = new Quaternion().setFromAxisAngle(along, -angle);
  // Local Y (wood grain and drum axis) projects out from the wall.
  const cross = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    -Math.PI / 2,
  );
  const deck = slope.clone().multiply(cross);
  const stop = new Quaternion()
    .setFromAxisAngle(along, Math.PI / 2)
    .multiply(deck);
  function place(
    model: "decking" | "stopper" | "drum",
    x: number,
    y: number,
    z: number,
    rotation: Quaternion,
  ) {
    const center = new Vector3(0, y, z).applyQuaternion(slope);
    const body = state.add(
      model,
      PEGS.wall + x,
      height + center.y,
      lip + center.z,
    );
    const part = state.parts.at(-1)!;
    // Preserve the individual drum spins and interpolate from this pose.
    part.rotation.premultiply(rotation);
    part.before.copy(part.rotation);
    body.setRotation(part.rotation, false);
    return part;
  }

  // Each section is independently socketed into the concrete. The stop
  // is fastened only to the last section so either can open the chute.
  const [thickness, , width] = props.decking.size;
  const boards = Array.from({ length: sections }, (_, i) =>
    place("decking", depth / 2, -thickness / 2, width / 2 + i * pitch, deck),
  );
  const lipBoard = boards[0];
  const sheet = wallSheets.stopper;
  const front = sheet.depth / 2;
  const a = new Vector3(-front, 0, -sheet.fasteners[0].x);
  const stopper = place(
    "stopper",
    depth / 2,
    a.z - thickness / 2,
    -front,
    stop,
  );
  const b = new Vector3(0, 0, -width / 2);
  const joint = world.createImpulseJoint(
    rapier.JointData.fixed(
      a,
      new Quaternion(),
      b,
      deck.clone().invert().multiply(stop),
    ),
    stopper.body,
    lipBoard.body,
    false,
  );
  joint.setContactsEnabled(false);
  const pin = {
    joint,
    head: new Vector3(front, 0, a.z),
    front: stopper.board!,
    back: lipBoard.board!,
  };
  pin.front.pins.add(pin);
  pin.back.pins.add(pin);

  // Let the heads overhang slightly so the load is visible from below.
  const [diameter, length] = props.drum.size;
  const radius = diameter / 2;
  const load = Array.from(
    { length: barrels },
    (_, i) =>
      place(
        "drum",
        depth - length / 2 + 0.05,
        radius + 0.001,
        radius + i * (diameter + 0.002),
        deck,
      ).body,
  );
  for (const part of [...boards, stopper]) part.board!.load = load;
}
