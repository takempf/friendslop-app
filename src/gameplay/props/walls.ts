import type Rapier from "@dimforge/rapier3d-compat";
import { Quaternion, Vector2, Vector3 } from "three";
import { BARREL_RAMP } from "@/constants/lab";
import type { Sheet } from "./crate";
import type { PropWorld } from "./PropWorld";
import type { Buoyancy } from "./buoyancy";

// In board space the sawn face points along +X. Rails run along Z,
// other timbers along Y. The ramp turns the whole board into place.
export const lumber = {
  plank: { size: [0.036, 2.4, 0.194], mass: 6.6, lift: 1.85 },
  rail: { size: [0.068, 0.18, 3.04], mass: 14, lift: 1.85 },
  post: { size: [0.12, 2.46, 0.16], mass: 19, lift: 1.85 },
  decking: {
    size: [0.13, BARREL_RAMP.depth, BARREL_RAMP.pitch - 0.006],
    mass: 92,
    lift: 1.85,
  },
  stopper: { size: [0.21, BARREL_RAMP.depth, 0.76], mass: 83, lift: 1.85 },
} satisfies Record<string, Buoyancy>;

const postSpacing = 1.41;
const railSpacing = 0.84;
const height = 1.25;

export function isLumber(model: string): model is keyof typeof lumber {
  return Object.hasOwn(lumber, model);
}

function sawnBoard(model: keyof typeof lumber): Sheet {
  const [depth, y, z] = lumber[model].size;
  const horizontal = model === "rail";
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
    fasteners:
      model === "stopper"
        ? [new Vector2(-0.15, 0)]
        : model === "plank" || horizontal
          ? [-1, 1].map(
              (s) =>
                new Vector2(0, s * (horizontal ? postSpacing : railSpacing)),
            )
          : [],
    outline: [
      new Vector2(-w, -h),
      new Vector2(w, -h),
      new Vector2(w, h),
      new Vector2(-w, h),
    ],
  };
}

export const wallSheets = {
  plank: sawnBoard("plank"),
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

export function buildWall(state: PropWorld, x: number, z: number) {
  const { add, world, rapier } = state;
  function member(
    model: keyof typeof lumber,
    dx: number,
    y: number,
    dz: number,
  ) {
    const id = state.parts.length;
    const body = add(model, x + dx, y, z + dz);
    return { body, wood: state.parts[id].board! };
  }
  // A pivot at one fixing and a compliant second nail let the free end
  // flex. Losing either fixing leaves the other bearing the board's weight.
  function pin(
    front: ReturnType<typeof member>,
    back: ReturnType<typeof member>,
    index: number,
  ) {
    const { sheet } = front.wood;
    const { x, y } = sheet.fasteners[index];
    const a = new Vector3(x, y, -sheet.depth / 2).applyQuaternion(
      sheet.rotation,
    );
    const b = a
      .clone()
      .add(front.body.translation())
      .sub(back.body.translation());
    const axis =
      sheet === wallSheets.rail ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
    const data =
      index === 1
        ? rapier.JointData.revolute(a, b, axis)
        : rapier.JointData.spring(0, 18000, 150, a, b);
    const joint = world.createImpulseJoint(data, front.body, back.body, false);
    joint.setContactsEnabled(false);
    const head = a.clone().addScaledVector(sheet.normal, sheet.depth);
    const link = { joint, head, front: front.wood, back: back.wood };
    front.wood.pins.add(link);
    back.wood.pins.add(link);
  }
  const railX = (lumber.post.size[0] + lumber.rail.size[0]) / 2;
  const plankX = railX + (lumber.rail.size[0] + lumber.plank.size[0]) / 2;
  const posts = [-1, 1].map((s) =>
    member("post", 0, lumber.post.size[1] / 2, s * postSpacing),
  );
  const rails = [-1, 1].map((s) => {
    const rail = member("rail", railX, height + s * railSpacing, 0);
    posts.forEach((post, i) => pin(rail, post, i));
    return rail;
  });
  for (let j = -5; j <= 5; j++) {
    const plank = member("plank", plankX, height, 0.24 * j);
    rails.forEach((rail, i) => pin(plank, rail, i));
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
