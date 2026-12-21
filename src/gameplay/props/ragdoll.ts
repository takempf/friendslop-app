import type Rapier from "@dimforge/rapier3d-compat";
import { MathUtils, Quaternion, Vector3 } from "three";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import type { RagdollAnchor } from "@/constants/lab";
import { FallPose } from "./fallPose";
import type { Model } from "./propBodies";
import type { PropWorld } from "./PropWorld";

type Part = PropWorld["parts"][number];
type Travel = [
  min: number,
  max: number,
  relaxed: number,
  braced: number,
  thrown?: number,
];
type Drive = [restStiffness: number, braceStiffness: number, inertia: number];

// Rapier exposes multi-axis motors on the raw joint set. Its angular
// channels are numbered 3..5. A revolute joint uses its own local X.
const channels = { x: 3, y: 4, z: 5 } as const;
const forceBased = 1;

// Heights are from the base of the stand. Both the rendered sockets and
// the joint anchors use the same pivot, including on the suspended rig.
export const limbs = {
  arm: { center: 2.17, pivot: 2.36 },
  forearm: { center: 1.78, pivot: 1.975 },
  leg: { center: 1.43, pivot: 1.66 },
  shin: { center: 0.945, pivot: 1.19 },
};

/** Keep the physics solver in charge of the pose, including against a wall
 * or when the player is holding one limb. All angles are parent-local. */
export function buildRagdoll(
  state: PropWorld,
  [x, base, z]: readonly [number, number, number],
  anchor: RagdollAnchor,
) {
  const { rapier, world } = state;
  const relative = new Quaternion(),
    previous = new Quaternion();
  const parts: Part[] = [];
  const sides: {
    forearm: Part;
    shin: Part;
    boot: Rapier.Collider;
    side: number;
  }[] = [];
  const joints = world.impulseJoints.raw;
  const links: {
    parent: Part;
    child: Part;
    velocity: Vector3;
    shock: number;
    drive: (dt: number) => void;
  }[] = [];
  const add = (model: Model, y: number, d = 0) => {
    const index = state.parts.length;
    const body = state.add(model, x, base + y, z + d, anchor);
    // Speculative contacts slow the chain together. Otherwise CCD can
    // stop a single limb on a peg while the rest keeps travelling.
    body.enableCcd(false);
    body.setSoftCcdPrediction(0.3);
    body.collider(0).setFriction(0.24);
    const part = state.parts[index];
    parts.push(part);
    return part;
  };

  const fall = new FallPose();
  let stance = 0,
    brace = 0;

  function link(
    parent: Part,
    child: Part,
    y: number,
    d: number,
    [rest, protect, inertia]: Drive,
    pitch: Travel,
    ...swing: [] | [roll: Travel, twist: Travel]
  ) {
    const local = (p: Part) => new Vector3(x, base + y, z + d).sub(p.position);
    const a = local(parent),
      b = local(child);
    const ball = swing.length === 2;
    const joint = world.createImpulseJoint(
      ball
        ? rapier.JointData.spherical(a, b)
        : rapier.JointData.revolute(a, b, { x: 0, y: 0, z: 1 }),
      parent.body,
      child.body,
      false,
    );
    joint.setContactsEnabled(false);
    const id = joint.handle;
    const side = Math.sign(d);
    const leg = child.model === "leg" || child.model === "shin";
    function motor(
      axis: keyof typeof channels,
      [lo, hi, neutral, guard, flung = guard]: Travel,
    ) {
      const channel = ball ? channels[axis] : channels.x;
      joints.jointSetLimits(id, channel, lo, hi);
      joints.jointConfigureMotorModel(id, channel, forceBased);
      const hinge = ball
        ? undefined
        : makeHinge(parent, child, b, (dislocated) => {
            // The replacement range begins at the old stop. Leaving a gap
            // here would cause a violent solver correction.
            lo = !dislocated ? pitch[0] : leg ? pitch[1] : -1.25;
            hi = !dislocated ? pitch[1] : leg ? 0.95 : pitch[0];
            joints.jointSetLimits(id, channel, lo, hi);
            // Checkpoints may change the hinge before the next solver step.
            joints.jointConfigureMotorPosition(
              id,
              channel,
              dislocated ? (lo + hi) / 2 : neutral,
              rest,
              1.65 * Math.sqrt(inertia * rest),
            );
          });

      // Match Rapier's per-axis half-angle coordinates. Antipodal
      // quaternions must produce the same spring forces.
      const coordinate = (q: Quaternion) =>
        2 * Math.asin(MathUtils.clamp(q.w < 0 ? -q[axis] : q[axis], -1, 1));
      return (tension: number, dt: number) => {
        const angle = coordinate(relative);
        const travel = angle - coordinate(previous);
        hinge?.update(angle, travel / dt);
        const displaced = hinge?.dislocated;
        if (displaced) tension = rest;
        const margin = Math.min(0.32, (hi - lo) * 0.18);
        // Brake on approach, including a fast limb that would cross the
        // soft zone in one tick. Let it flex away again without sticking.
        const remaining = travel > 0 ? hi - angle : angle - lo;
        const brake =
          MathUtils.smoothstep(2 * Math.abs(travel) - remaining, -margin, 0) *
          Math.min(1, Math.abs(travel) / 0.04);
        const limit = MathUtils.clamp(angle, lo + margin, hi - margin);
        const strain = Math.min(1, Math.abs(angle - limit) / margin);
        const stop = protect * (0.5 + 2.5 * brace) * strain * strain;
        const stiffness = tension + stop;
        const pose = MathUtils.lerp(
          neutral,
          fall.angle(child.model, side, axis, guard, flung),
          brace,
        );
        const target = MathUtils.lerp(
          displaced ? (lo + hi) / 2 : leg ? pose * (1 - stance) : pose,
          limit,
          stop / stiffness,
        );
        joints.jointConfigureMotorPosition(
          id,
          channel,
          target,
          stiffness,
          1.65 * Math.sqrt(inertia * stiffness) +
            2 * brake * Math.sqrt(inertia * protect),
        );
      };
    }
    const motors = [motor("z", pitch)];
    if (ball) motors.push(motor("x", swing[0]), motor("y", swing[1]));
    links.push({
      parent,
      child,
      velocity: new Vector3(),
      shock: 0,
      drive(dt) {
        // A struck limb yields locally while the rest of the body braces.
        const tension =
          MathUtils.lerp(rest, protect, brace) * (1 - 0.9 * this.shock) +
          (leg ? 3 * protect * stance : 0);
        for (const update of motors) update(tension, dt);
      },
    });
  }

  // Facing +X, elbows flex about +Z and knees about -Z. Small bends
  // throughout the chain give the unweighted body a relaxed resting pose.
  const hip = add("hip", 1.77);
  const torso = add("torso", 2.17);
  hip.body.setAdditionalSolverIterations(4);
  link(
    hip,
    torso,
    1.88,
    0,
    [10, 65, 0.32],
    [-0.92, 0.48, -0.13, -0.42, 0.15],
    [-0.48, 0.48, 0, 0],
    [-0.62, 0.62, 0, 0],
  );
  link(
    torso,
    add("head", 2.63),
    2.46,
    0,
    [3.5, 19, 0.08],
    [-0.85, 0.68, -0.14, -0.46],
    [-0.56, 0.56, 0, 0],
    [-1.15, 1.15, 0, 0],
  );
  for (const side of [-1, 1]) {
    const shoulder = 0.322 * side,
      socket = 0.108 * side;
    const upper = add("arm", limbs.arm.center, shoulder);
    link(
      torso,
      upper,
      limbs.arm.pivot,
      shoulder,
      [3.5, 80, 0.22],
      [-0.91, 2.65, 0.36, 1.26, 0.61],
      [
        side > 0 ? -2.3 : -0.4,
        side > 0 ? 0.4 : 2.3,
        -0.22 * side,
        -0.27 * side,
        -1.42 * side,
      ],
      [-1.45, 1.45, 0.38 * side, 0.44 * side],
    );
    const forearm = add("forearm", limbs.forearm.center, shoulder);
    link(
      upper,
      forearm,
      limbs.forearm.pivot,
      shoulder,
      [1.6, 33, 0.06],
      [-0.08, 2.52, 0.75, 2.26, 0.6],
    );
    const thigh = add("leg", limbs.leg.center, socket);
    link(
      hip,
      thigh,
      limbs.leg.pivot,
      socket,
      [9, 52, 0.44],
      [-0.48, 2.08, 0.48, 0.94, 0.1],
      [
        side > 0 ? -0.95 : -0.25,
        side > 0 ? 0.25 : 0.95,
        -0.13 * side,
        -0.27 * side,
      ],
      [-0.7, 0.7, -0.1 * side, -0.16 * side],
    );
    const shin = add("shin", limbs.shin.center, socket);
    // The boot shares the lower leg's mass and carries its own contact patch.
    const boot = world.createCollider(
      rapier.ColliderDesc.roundCuboid(0.106, 0.031, 0.058, 0.02)
        .setTranslation(0.052, -0.19, 0)
        .setDensity(0)
        .setFriction(0.42),
      shin.body,
    );
    sides.push({ forearm, shin, boot, side });
    link(
      thigh,
      shin,
      limbs.shin.pivot,
      socket,
      [4, 24, 0.16],
      [-2.42, 0.06, -0.62, -1.12, -0.46],
    );
  }

  const down = new rapier.Ray(new Vector3(), new Vector3(0, -1, 0));
  const lever = new Vector3(),
    kick = new Vector3();
  function outsideRig(collider: Rapier.Collider) {
    const body = collider.parent();
    return !parts.some((part) => part.body === body);
  }
  function groundBelow(origin: Rapier.Vector, distance: number) {
    down.origin = origin;
    const hit = world.castRayAndGetNormal(
      down,
      distance,
      false,
      rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      GROUND_RAY_COLLISION_GROUPS,
      undefined,
      undefined,
      outsideRig,
    );
    return hit && hit.normal.y > 0.6 ? hit.timeOfImpact : Infinity;
  }
  function planted(shin: Part, boot: Rapier.Collider) {
    // Probe at impact time. The fixed display pose has no solver contacts.
    const q = shin.rotation;
    return (
      q.x * q.x + q.z * q.z <= 0.15 &&
      groundBelow(boot.translation(), 0.075) < Infinity
    );
  }

  // A tangential impulse and its reaction make a rotational impulse across
  // the limb without adding any translation to the whole ragdoll.
  function swing(root: Part, end: Part, impulse: Vector3, scale: number) {
    lever.subVectors(end.position, root.position).normalize();
    kick
      .copy(impulse)
      .addScaledVector(lever, -impulse.dot(lever))
      .multiplyScalar(scale);
    end.body.applyImpulse(kick, true);
    root.body.applyImpulse(kick.negate(), true);
  }
  let started = false;
  function impact(part: Part, impulse: Vector3, contact: Vector3) {
    part.hinge?.strike(contact, impulse);
    if (part !== torso && part !== hip) return;
    // Vary the two sides reproducibly for everyone simulating this hit.
    const bias =
      0.22 * Math.sin(contact.x * 17 + contact.y * 23 + contact.z * 13);
    let supported = true;
    for (const { forearm, shin, boot, side } of sides) {
      const grounded = planted(shin, boot);
      supported &&= grounded;
      swing(torso, forearm, impulse, 0.06 * (1 + side * bias));
      swing(
        hip,
        shin,
        impulse,
        (grounded ? -0.135 : -0.018) * (1 - side * bias),
      );
    }
    // On a light hit the upper body yields before the legs buckle. A
    // launch or loss of footing releases that support immediately.
    if (!started && supported) stance = 1;
  }

  const step = (dt: number) => {
    if (hip.body.isFixed() || hip.sleeping) return;
    // Measure impact from velocity changes, including hits against the pegs.
    // Splay on a fast upward launch, then bring the arms up to protect
    // the head, tuck the chin and draw in the knees on the way down.
    const v = torso.body.linvel();
    let speedSq = 0;
    let rotating = false;
    const clearance =
      v.y < -0.8 ? groundBelow(torso.position, 1 - v.y * 0.4) : Infinity;
    let danger = fall.update(dt, torso.rotation, v.y, clearance);
    for (const link of links) {
      const now = link.child === torso ? v : link.child.body.linvel();
      // A joint can spin in place while its centre hardly moves.
      rotating ||=
        Math.abs(link.child.rotation.dot(link.child.before)) < 0.99999;
      const hit = MathUtils.smoothstep(link.velocity.distanceTo(now), 1.3, 5);
      speedSq = Math.max(speedSq, link.velocity.copy(now).lengthSq());
      link.shock = Math.max(hit, link.shock - dt * 4);
      danger = Math.max(danger, hit);
    }
    brace = MathUtils.damp(brace, danger, danger > brace ? 22 : 5, dt);
    // Reconfiguring a motor wakes its whole island. Leave the springs
    // running with their current settings once the pose has settled.
    if (stance > 0) {
      stance = Math.max(0, stance - dt * 3);
      if (speedSq > 9 || !sides.some(({ shin, boot }) => planted(shin, boot)))
        stance = 0;
    } else if (started && speedSq < 0.04 && brace < 0.012 && !rotating) return;
    started = true;
    for (const link of links) {
      previous.copy(link.parent.before).invert().multiply(link.child.before);
      relative
        .copy(link.parent.rotation)
        .invert()
        .multiply(link.child.rotation);
      link.drive(dt);
    }
  };
  state.rigs.set(anchor, {
    parts,
    impact,
    mass: parts.reduce((total, p) => total + p.body.mass(), 0),
    step,
  });
}

// A healthy hinge resists extension. An overloaded hinge stays attached
// but can bend only on the far side of its original stop until lab reset.
function makeHinge(
  parent: Part,
  child: Part,
  pivot: Vector3,
  changeRange: (dislocated: boolean) => void,
) {
  const knee = child.model === "shin";
  const direction = knee ? 1 : -1;
  const axis = new Vector3(),
    lever = new Vector3();
  let displaced = false,
    load = 0;
  const hinge = {
    get dislocated() {
      return displaced;
    },
    set dislocated(value: boolean) {
      load = 0;
      if (value === displaced) return;
      displaced = value;
      changeRange(value);
    },
    strike(contact: Vector3, impulse: Vector3) {
      // A direct strike at a straight joint may be stopped within one
      // solver tick. Keep its angular impulse about the pin for that tick.
      lever.copy(pivot).applyQuaternion(child.rotation).add(child.position);
      lever.subVectors(contact, lever).cross(impulse);
      axis.set(0, 0, direction).applyQuaternion(child.rotation);
      load += lever.dot(axis);
    },
    update(angle: number, speed: number) {
      const overload = direction * speed > 14 || load > (knee ? 3.8 : 2.8);
      load = 0;
      if (displaced || !overload || direction * angle <= 0.02) return;
      this.dislocated = true;
      // The small opposing torques give a single snap with no net kick.
      axis
        .set(0, 0, direction * (knee ? 0.065 : 0.03))
        .applyQuaternion(parent.rotation);
      child.body.applyTorqueImpulse(axis, true);
      parent.body.applyTorqueImpulse(axis.negate(), true);
    },
  };
  child.hinge = hinge;
  return hinge;
}
