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
  postSpacing,
  railSpacing,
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
  // Append the new structure after the existing props to keep their IDs.
  const addStructure = buildBlastBay(state);
  addSideBoards();
  addStructure();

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

function buildBlastBay(state: PropWorld) {
  const { add } = state;
  const { x, z, single, pair, rear } = BLAST_BAY;
  const pitch = props.rail.size[2] + 0.02;
  const header = props.post.size[1] - 0.05;
  const deck = header + props.rail.size[1] / 2;
  const top = deck + props.panel.size[0];
  const bays = [
    { center: z - pitch, dx: 0.35, rows: [2, 1] },
    { center: z, dx: -0.2, rows: [3, 2, 1] },
    { center: z + pitch, dx: 0.3, rows: [3, 2] },
  ].map((bay) => ({ ...bay, load: [] as RigidBody[] }));

  function row(
    { center, dx, rows, load }: (typeof bays)[number],
    level: number,
  ) {
    const count = rows[level];
    const size = props.crate.size[1];
    const y = top + size / 2 + 0.003 + level * (size + 0.005);
    for (let i = 0; i < count; i++)
      load.push(add("crate", x + dx, y, center + (i - (count - 1) / 2) * 0.8));
  }

  // Reuse the original ten crate slots for two loose cases beside the
  // first drum and the bottom rows on the deck, preserving the drum IDs.
  add("explosive", ...single);
  for (const y of [0.382, 1.147]) add("crate", x, y, single[2] - 0.96);
  row(bays[0], 0);
  add("drum", x, 0.456, single[2] - 1.8);
  add("explosive", ...pair);
  add("explosive", ...rear);
  row(bays[1], 0);
  row(bays[2], 0);

  return () => {
    for (const bay of bays)
      for (let i = 1; i < bay.rows.length; i++) row(bay, i);
    for (const { center, load } of bays)
      buildBlastSpan(state, center, header, deck, load);
  };
}

function buildBlastSpan(
  state: PropWorld,
  z: number,
  header: number,
  deck: number,
  load: RigidBody[],
) {
  const { x } = BLAST_BAY;
  const [postDepth, height] = props.post.size;
  const [railDepth] = props.rail.size;
  const [thickness, , width] = props.panel.size;
  const axis = new Vector3(1, 0, 0);
  function member(
    model: "post" | "rail" | "plank",
    at: number,
    y: number,
    dz = 0,
  ) {
    const body = state.add(model, at, y, z + dz);
    const part = state.parts.at(-1)!;
    part.board!.load = load;
    if (body.isDynamic()) load.push(body);
    return part;
  }

  // Double posts at the seams let adjacent spans fail independently.
  // All bolts pass along X, even through the angled braces at the back.
  for (const side of [1, -1]) {
    const at = x + side * railSpacing;
    const posts = [-1, 1].map((end) =>
      member(
        "post",
        at - (postDepth + railDepth) / 2,
        height / 2,
        end * postSpacing,
      ),
    );
    function rail(y: number) {
      const beam = member("rail", at, y);
      posts.forEach((post, i) => pinBoards(state, beam, post, i, axis));
      return beam;
    }
    rail(header);
    if (side > 0) continue;
    const angle = Math.PI / 6;
    const rise = railSpacing * Math.cos(angle);
    const mid = 1.35;
    const rails = [rail(mid - rise), rail(mid + rise)];
    const face = at + (railDepth + props.plank.size[0]) / 2;
    for (const end of [-1, 1]) {
      const brace = member("plank", face, mid, end * 0.77);
      orient(brace, new Quaternion().setFromAxisAngle(axis, -end * angle));
      rails.forEach((beam, i) => pinBoards(state, brace, beam, i, axis));
    }
  }

  // Lay the panels loose so they slide off a falling beam independently.
  const flat = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    Math.PI / 2,
  );
  for (let i = 0; i < 6; i++) {
    const at = z + (i - 2.5) * (width + 0.006);
    load.push(state.add("panel", x, deck + thickness / 2, at));
    orient(state.parts.at(-1)!, flat);
  }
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
