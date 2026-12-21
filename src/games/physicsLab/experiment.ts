import type { RigidBody } from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import {
  BARREL_RAMP,
  BLAST_BAY,
  DROP_SLOTS,
  LAB,
  PEGS,
  POOL,
} from "@/constants/lab";
import { props } from "@/gameplay/props/propBodies";
import { type PropWorld } from "@/gameplay/props/PropWorld";
import { buildRagdoll } from "@/gameplay/props/ragdoll";
import {
  buildWall,
  pinBoards,
  shelfSpacing,
  wallSheets,
} from "@/gameplay/props/walls";

// The experiment layout is the only part that gets rebuilt by Reset Lab.
export function buildExperiment(state: PropWorld) {
  const { rapier, world, add } = state;
  const [px, py, pz] = LAB.pivot;
  const pivot = world.createRigidBody(
    rapier.RigidBodyDesc.fixed().setTranslation(...LAB.pivot),
  );
  const addSideBoards = buildLoadTest(state);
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
  buildBlastBay(state);
  // Append the four new planks so all other experiments keep their network IDs.
  addSideBoards();

  return () => world.removeRigidBody(pivot);
}

function orient(part: PropWorld["parts"][number], rotation: Quaternion) {
  // Preserve individual drum spins and interpolate from the assembled pose.
  part.rotation.premultiply(rotation);
  part.before.copy(part.rotation);
  part.body.setRotation(part.rotation, false);
  return part;
}

function buildLoadTest(state: PropWorld) {
  const { add, parts } = state;
  const x = POOL.x + POOL.halfX + 0.44;
  const z = -16.75;
  const height = props.timber.size[1];
  const [depth, width] = props.bearer.size;
  const thickness = props.shelf.size[0];
  const top = height + depth + thickness;
  const flat = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    Math.PI / 2,
  );
  const load: RigidBody[] = [];
  // Each crossbeam is fastened to just one upright. Breaking either leg
  // lets that end of the deck tip under the weight of the drums.
  const beams = [-1, 1].map((side) => {
    const at = z + side * shelfSpacing;
    add("timber", x, height / 2, at);
    const leg = parts.at(-1)!;
    load.push(add("bearer", x, height + depth / 2, at));
    const beam = orient(parts.at(-1)!, flat);
    pinBoards(state, beam, leg, 0);
    leg.board!.load = beam.board!.load = load;
    return beam;
  });
  function plank(index: number) {
    load.push(add("shelf", x + (index * width) / 5, top - thickness / 2, z));
    const board = orient(parts.at(-1)!, flat);
    board.board!.load = load;
    beams.forEach((beam, i) => pinBoards(state, board, beam, i));
  }
  plank(0);
  for (const dz of [-1.25, -0.42, 0.41, 1.24])
    load.push(
      add("drum", x - 0.05, top + props.drum.size[1] / 2 + 0.005, z + dz),
    );
  return () => [-2, -1, 1, 2].forEach(plank);
}

function buildBlastBay({ add }: PropWorld) {
  const { single, pair, rear } = BLAST_BAY;
  // Open towards the bridge. Expose the drums between stacks of plywood
  // so the player can shoot either the charge or its surrounding cover.
  const stack = (x: number, z: number, count = 1) => {
    for (let i = 0; i < count; i++) add("crate", x, 0.382 + 0.765 * i, z);
  };
  add("explosive", ...single);
  stack(single[0], single[2] - 0.96, 2);
  stack(single[0] - 0.42, single[2] + 0.95);
  stack(single[0] - 1.36, single[2] - 0.52);
  add("drum", single[0] - 1.85, 0.456, single[2] + 0.68);

  add("explosive", ...pair);
  add("explosive", ...rear);
  stack(pair[0] - 0.34, pair[2] - 1.1, 2);
  stack(pair[0] - 1.17, pair[2] + 0.46);
  stack(rear[0] - 0.95, rear[2], 2);
  stack(rear[0] + 0.22, rear[2] + 0.94);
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
    state.add(model, PEGS.wall + x, height + center.y, lip + center.z);
    return orient(state.parts.at(-1)!, rotation);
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
