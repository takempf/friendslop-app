import type Rapier from "@dimforge/rapier3d-compat";
import { Quaternion, Vector2, Vector3 } from "three";
import { BARREL_RAMP } from "@/constants/lab";
import type { Sheet } from "./crate";
import type { PropWorld } from "./PropWorld";
import type { Buoyancy } from "./buoyancy";

// In board space the sawn face points along +X. Rails run along Z,
// other timbers along Y. The shelf and ramp turn boards into place.
export const lumber = {
  timber: { size: [0.24, 1.55, 0.24], mass: 46, lift: 1.85 },
  bearer: { size: [0.14, 1.24, 0.22], mass: 20, lift: 1.85 },
  shelf: { size: [0.1, 0.242, 3.72], mass: 47, lift: 1.85 },
  plank: { size: [0.036, 2.4, 0.194], mass: 6.6, lift: 1.85 },
  panel: { size: [0.04, 2.4, 0.5], mass: 15, lift: 1.85 },
  rail: { size: [0.068, 0.18, 3.04], mass: 14, lift: 1.85 },
  post: { size: [0.12, 2.46, 0.16], mass: 19, lift: 1.85 },
  decking: {
    size: [0.13, BARREL_RAMP.depth, BARREL_RAMP.pitch - 0.006],
    mass: 92,
    lift: 1.85,
  },
  stopper: { size: [0.21, BARREL_RAMP.depth, 0.76], mass: 83, lift: 1.85 },
} satisfies Record<string, Buoyancy>;

export const postSpacing = 1.41;
export const railSpacing = 0.84;
export const shelfSpacing = 1.47;
const height = 1.25;

export function isLumber(model: string): model is keyof typeof lumber {
  return Object.hasOwn(lumber, model);
}

function sawnBoard(model: keyof typeof lumber): Sheet {
  const [depth, y, z] = lumber[model].size;
  const horizontal = model === "rail" || model === "shelf";
  const spacing = {
    shelf: shelfSpacing,
    rail: postSpacing,
    plank: railSpacing,
  };
  const fasteners: Vector2[] = [];
  if (model === "bearer") fasteners.push(new Vector2());
  if (model === "stopper") fasteners.push(new Vector2(-0.15, 0));
  if (model === "plank" || model === "rail" || model === "shelf")
    for (const sign of [-1, 1])
      fasteners.push(new Vector2(0, sign * spacing[model]));
  const w = (horizontal ? y : z) / 2;
  const h = (horizontal ? z : y) / 2;
  const rotation = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    Math.PI / 2,
  );
  if (horizontal)
    rotation.multiply(
      new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2),
    );
  return {
    area: 4 * w * h,
    depth,
    offset: 0,
    solid: true,
    rotation,
    normal: new Vector3(1, 0, 0),
    shift: new Vector2(0.22, 0.17),
    fasteners,
    outline: [
      new Vector2(-w, -h),
      new Vector2(w, -h),
      new Vector2(w, h),
      new Vector2(-w, h),
    ],
  };
}

export const wallSheets = {
  timber: sawnBoard("timber"),
  bearer: sawnBoard("bearer"),
  shelf: sawnBoard("shelf"),
  plank: sawnBoard("plank"),
  panel: sawnBoard("panel"),
  rail: sawnBoard("rail"),
  post: sawnBoard("post"),
  decking: sawnBoard("decking"),
  stopper: sawnBoard("stopper"),
};

type Pin = {
  joint: Rapier.ImpulseJoint;
  head: Vector3;
  front: Member;
  back: Member;
};
export type Member = {
  sheet: Sheet;
  pins: Set<Pin>;
  load?: Rapier.RigidBody[];
};

type Part = PropWorld["parts"][number];

export function pinBoards(
  { world, rapier }: PropWorld,
  front: Part,
  back: Part,
  index: number,
  hingeAxis?: Vector3,
) {
  const { sheet } = front.board!;
  const { x, y } = sheet.fasteners[index];
  const a = new Vector3(x, y, -sheet.depth / 2).applyQuaternion(sheet.rotation);
  const b = a
    .clone()
    .applyQuaternion(front.rotation)
    .add(front.body.translation())
    .sub(back.body.translation())
    .applyQuaternion(back.rotation.clone().invert());
  // Both shelf ends can hinge across the grain as a support falls. The
  // lighter wall boards use one compliant fixing so their free end flexes.
  const { JointData } = rapier;
  let data: Rapier.JointData;
  if (hingeAxis) data = JointData.revolute(a, b, hingeAxis);
  else if (front.model === "bearer")
    data = JointData.fixed(
      a,
      new Quaternion(),
      b,
      back.rotation.clone().invert().multiply(front.rotation),
    );
  else if (front.model === "shelf")
    data = JointData.revolute(a, b, new Vector3(0, 1, 0));
  else if (index === 1)
    data = JointData.revolute(
      a,
      b,
      front.model === "rail" ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1),
    );
  else data = JointData.spring(0, 18000, 150, a, b);
  const joint = world.createImpulseJoint(data, front.body, back.body, false);
  joint.setContactsEnabled(false);
  const head = a.clone().addScaledVector(sheet.normal, sheet.depth);
  const link = { joint, head, front: front.board!, back: back.board! };
  link.front.pins.add(link);
  link.back.pins.add(link);
}

export function buildWall(state: PropWorld, x: number, z: number) {
  function member(
    model: keyof typeof lumber,
    dx: number,
    y: number,
    dz: number,
  ) {
    state.add(model, x + dx, y, z + dz);
    return state.parts.at(-1)!;
  }
  const railX = (lumber.post.size[0] + lumber.rail.size[0]) / 2;
  const plankX = railX + (lumber.rail.size[0] + lumber.plank.size[0]) / 2;
  const posts = [-1, 1].map((s) =>
    member("post", 0, lumber.post.size[1] / 2, s * postSpacing),
  );
  const rails = [-1, 1].map((s) => {
    const rail = member("rail", railX, height + s * railSpacing, 0);
    posts.forEach((post, i) => pinBoards(state, rail, post, i));
    return rail;
  });
  for (let j = -5; j <= 5; j++) {
    const plank = member("plank", plankX, height, 0.24 * j);
    rails.forEach((rail, i) => pinBoards(state, plank, rail, i));
  }
}

// The fastener runs through the thickness of both boards. Either side
// can be shot out. A shattered member loses all its remaining connections.
export function cutPins(
  world: Rapier.World,
  board: Member,
  hit: Vector3,
  shattered: boolean,
  strength: number,
) {
  let cut = false;
  for (const pin of board.pins) {
    const { joint, front, back } = pin;
    const anchor = board === front ? joint.anchor1() : joint.anchor2();
    if (!shattered && Math.hypot(anchor.y - hit.y, anchor.z - hit.z) > 0.055)
      continue;
    if (strength > 0) {
      // The timber springs away from the backing as a nail pulls free.
      // Apply the reaction at the seam, so the remaining nail is a pivot.
      const a = joint.body1(),
        b = joint.body2();
      const rotation = new Quaternion().copy(a.rotation());
      const at = new Vector3()
        .copy(joint.anchor1())
        .applyQuaternion(rotation)
        .add(a.translation());
      const kick = new Vector3(1, 0, 0)
        .applyQuaternion(rotation)
        .multiplyScalar(Math.sqrt(strength) * (shattered ? 0.48 : 1.1));
      a.applyImpulseAtPoint(kick, at, true);
      b.applyImpulseAtPoint(kick.negate(), at, true);
    }
    world.removeImpulseJoint(joint, true);
    cut = true;
    front.pins.delete(pin);
    back.pins.delete(pin);
  }
  // A resting load can span multiple sleeping contact islands. Removing
  // the collider by itself only wakes some of the supported bodies.
  if (cut || shattered) for (const body of board.load ?? []) body.wakeUp();
  return cut;
}
