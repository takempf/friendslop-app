import * as THREE from "three";
import type { RapierRigidBody } from "@react-three/rapier";
import {
  RIM_CENTERLINE,
  BALL_RADIUS,
  BALL_COUNT,
  NET_ANCHOR_DROP,
  NET_LOOPS as LOOPS,
} from "@/constants/basketball";

const ROWS = 9;
export const NET_HEIGHT = 0.57; // settled distance from the top of the rim
const CORD_RADIUS = 0.0048;
const CONTACT_RADIUS = BALL_RADIUS + CORD_RADIUS;
export const CORD_COUNT = 2 * LOOPS * (ROWS - 1);

// Unit-length cords flare into the knots at each end.
export const cordProfile = [
  new THREE.Vector2(0, -0.565),
  new THREE.Vector2(0.0086, -0.51),
  new THREE.Vector2(CORD_RADIUS, -0.43),
  new THREE.Vector2(CORD_RADIUS, 0.43),
  new THREE.Vector2(0.0086, 0.51),
  new THREE.Vector2(0, 0.565),
];

type Ball = Pick<
  RapierRigidBody,
  "translation" | "linvel" | "angvel" | "isDynamic" | "setLinvel" | "setAngvel"
>;

function knot(i: number) {
  const row = Math.floor(i / LOOPS);
  const angle = (((i % LOOPS) + (row % 2) * 0.5) * 2 * Math.PI) / LOOPS;
  const t = row / (ROWS - 1);
  // The hanging braid narrows into a throat smaller than the ball.
  const r = THREE.MathUtils.lerp(RIM_CENTERLINE, 0.082, t * (1.35 - 0.35 * t));
  const rest = new THREE.Vector3(
    r * Math.cos(angle),
    -THREE.MathUtils.lerp(NET_ANCHOR_DROP, NET_HEIGHT, t),
    r * Math.sin(angle),
  );
  return {
    rest,
    pinned: row === 0,
    point: rest.clone(),
    previous: rest.clone(),
    velocity: new THREE.Vector3(),
    scratch: rest.clone(),
  };
}
type Knot = ReturnType<typeof knot>;

function link(a: Knot, b: Knot) {
  return { a, b, length: a.rest.distanceTo(b.rest) };
}
type Link = ReturnType<typeof link>;

function contact() {
  return {
    body: null as Ball | null,
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
    center: new THREE.Vector3(),
    travel: new THREE.Vector3(),
    reaction: new THREE.Vector3(),
    pressure: 0,
    exposure: 0,
    weight: 0,
  };
}
type Contact = ReturnType<typeof contact>;

export function createNet() {
  const knots = Array.from({ length: ROWS * LOOPS }, (_, i) => knot(i));
  const cords: Link[] = [];
  const hoops: Link[] = [];
  for (let row = 1; row < ROWS; row++) {
    const offset = row % 2 ? -1 : 1;
    for (let j = 0; j < LOOPS; j++) {
      const top = knots[(row - 1) * LOOPS + j];
      const bottom = knots[row * LOOPS + j];
      cords.push(
        link(top, bottom),
        link(top, knots[row * LOOPS + ((j + offset + LOOPS) % LOOPS)]),
      );
      // Soft cross-links approximate the resistance of the knotted diamonds
      // to folding completely flat. Only the diagonal cords are drawn.
      hoops.push(link(bottom, knots[row * LOOPS + ((j + 1) % LOOPS)]));
    }
  }
  return {
    knots,
    cords,
    hoops,
    contacts: Array.from({ length: BALL_COUNT }, contact),
    near: [] as Contact[],
    pose: new THREE.Object3D(),
    direction: new THREE.Vector3(),
    delta: new THREE.Vector3(),
    slip: new THREE.Vector3(),
    asleep: true,
  };
}

type Net = ReturnType<typeof createNet>;

function constrain(
  { a, b, length }: Link,
  strength: number,
  delta: THREE.Vector3,
) {
  delta.subVectors(b.point, a.point);
  const distance = delta.length();
  if (distance < 1e-7) return;
  // A cord goes slack much more readily than it stretches.
  const k = distance < length ? 0.09 : strength;
  delta.multiplyScalar(
    ((k * (distance - length)) / distance) * (a.pinned ? 1 : 0.5),
  );
  if (!a.pinned) a.point.add(delta);
  b.point.sub(delta);
}

function collide(net: Net, ball: Contact) {
  const { direction, delta, slip } = net;
  // Push the closest point on each actual cord out of the sphere, sharing
  // the correction between its two knots according to the contact location.
  for (const { a, b } of net.cords) {
    const ab = direction.subVectors(b.point, a.point);
    const d = delta.subVectors(a.point, ball.center);
    const t = THREE.MathUtils.clamp(
      -d.dot(ab) / Math.max(ab.lengthSq(), 1e-9),
      0,
      1,
    );
    d.addScaledVector(ab, t);
    const d2 = d.lengthSq();
    if (d2 >= CONTACT_RADIUS * CONTACT_RADIUS || d2 < 1e-12) continue;
    const distance = Math.sqrt(d2);
    const overlap = CONTACT_RADIUS - distance;
    d.multiplyScalar(1 / distance);
    // The weave drags along the surface until it slips. Limit the friction
    // correction by the normal load, and never push through the sphere.
    slip.subVectors(b.scratch, b.point).multiplyScalar(t).add(ball.travel);
    slip.addScaledVector(a.scratch, 1 - t).addScaledVector(a.point, t - 1);
    slip.addScaledVector(d, -slip.dot(d)).clampLength(0, 0.5 * overlap);
    // A brush against the outside can move the skirt freely. Only an
    // outward stretch from inside the net draws the weave taut.
    const inside = d.x * a.rest.x + d.z * a.rest.z >= 0;
    const load = overlap * (inside ? 1 : 0.065);
    ball.pressure += load;
    ball.reaction.addScaledVector(d, -load);
    d.multiplyScalar(overlap).add(slip);
    const s = a.pinned ? 0 : 1 - t;
    const inv = 1 / Math.max(0.5, s * s + t * t);
    a.point.addScaledVector(d, s * inv);
    b.point.addScaledVector(d, t * inv);
  }
}

function solve(net: Net, h: number) {
  const { knots, cords, hoops, near, delta } = net;
  const damping = Math.exp(-5 * h);
  for (let i = LOOPS; i < knots.length; i++) {
    const k = knots[i];
    k.scratch.copy(k.point);
    // Rest already includes the sag under gravity. The restoring force
    // lets the skirt swing back through centre after the ball clears it.
    k.velocity
      .multiplyScalar(damping)
      .addScaledVector(delta.subVectors(k.rest, k.point), h * 76);
    k.point.addScaledVector(k.velocity, h);
  }
  for (const ball of near) ball.pressure = 0;
  for (let pass = 0; pass < 3; pass++) {
    for (const link of hoops) constrain(link, 0.14, delta);
    for (const link of cords) constrain(link, 0.72, delta);
    for (const ball of near) collide(net, ball);
  }
  // Count only the time spent in contact. A fast ball can touch the weave
  // for just part of a tick. Saturate as more cords press against it.
  for (const ball of near) {
    ball.exposure += h * (1 - Math.exp(-ball.pressure / (h * 16)));
    ball.weight += ball.pressure;
  }
  for (let i = LOOPS; i < knots.length; i++) {
    const k = knots[i];
    k.velocity
      .subVectors(k.point, k.scratch)
      .multiplyScalar(1 / h)
      .clampLength(0, 5);
  }
}

// Integrate pressure once per tick so rendering and the number of overlapping
// cords cannot apply repeated velocity changes to a Rapier body.
function resist(sample: Contact, funnelStrength: number) {
  const { body, weight, reaction } = sample;
  if (!body || weight <= 0 || !body.isDynamic()) return;
  const v = body.linvel();
  const speed = Math.hypot(v.x, v.y, v.z);
  // One-sided contacts have less grip.
  const bias = Math.min(1, Math.hypot(reaction.x, reaction.z) / weight);
  const drag =
    sample.exposure * (34 + 5 * Math.min(speed, 10)) * (1 - 0.35 * bias);
  // Cords slip over the surface, so spin decays more slowly than downward
  // speed. A ball turning in place still feels the grip of the weave.
  const spin = body.angvel();
  if (spin.x || spin.y || spin.z) {
    const keep = Math.exp(-0.6 * drag);
    body.setAngvel(
      { x: spin.x * keep, y: spin.y * keep, z: spin.z * keep },
      true,
    );
  }
  if (speed < 1e-5) return;
  // The opening allows more vertical travel than lateral travel and some
  // tension redirects the ball.
  const vertical = Math.exp(-drag);
  const sideways = Math.exp(-drag * 2.3);
  const guide = (funnelStrength * (1 - sideways) * speed) / weight;
  body.setLinvel(
    {
      x: v.x * sideways + reaction.x * guide,
      y: v.y * vertical,
      z: v.z * sideways + reaction.z * guide,
    },
    true,
  );
}

export function stepNet(
  net: Net,
  dt: number,
  [x, y, z]: [number, number, number],
  balls: readonly (Ball | null)[],
  funnelStrength: number,
): boolean {
  if (dt <= 0) return !net.asleep;
  const { knots, near, contacts } = net;
  const steps = Math.ceil(dt * 180);
  near.length = 0;
  for (let i = 0; i < BALL_COUNT; i++) {
    const body = balls[i];
    const sample = contacts[i];
    if (!body) {
      sample.body = null;
      continue;
    }
    const p = body.translation();
    const localY = p.y - y;
    if (
      localY > CONTACT_RADIUS ||
      localY < -NET_HEIGHT - 0.35 ||
      (p.x - x) ** 2 + (p.z - z) ** 2 > 0.65 ** 2
    ) {
      sample.body = null;
      continue;
    }
    sample.from.copy(sample.to);
    sample.to.set(p.x - x, localY, p.z - z);
    if (
      sample.body !== body ||
      sample.from.distanceToSquared(sample.to) > 0.5 ** 2
    )
      sample.from.copy(sample.to);
    sample.body = body;
    sample.travel.subVectors(sample.to, sample.from).multiplyScalar(1 / steps);
    sample.reaction.set(0, 0, 0);
    sample.weight = 0;
    sample.exposure = 0;
    near.push(sample);
  }
  if (net.asleep && near.length === 0) return false;
  for (const k of knots) k.previous.copy(k.point);

  // Sweep between physics samples so a fast shot cannot skip the throat.
  for (let step = 1; step <= steps; step++) {
    for (const ball of near)
      ball.center.lerpVectors(ball.from, ball.to, step / steps);
    solve(net, dt / steps);
  }
  for (const ball of near) resist(ball, funnelStrength);

  net.asleep =
    near.length === 0 &&
    knots.every(
      (k) =>
        k.velocity.lengthSq() < 1e-4 &&
        k.point.distanceToSquared(k.rest) < 1e-6,
    );
  if (net.asleep)
    for (const k of knots) {
      k.point.copy(k.rest);
      k.velocity.set(0, 0, 0);
    }
  return !net.asleep;
}

const up = new THREE.Vector3(0, 1, 0);

export function drawNet(net: Net, cords: THREE.InstancedMesh, alpha: number) {
  const { knots, pose, direction } = net;
  for (const k of knots) k.scratch.lerpVectors(k.previous, k.point, alpha);
  let i = 0;
  for (const { a, b } of net.cords) {
    pose.position.lerpVectors(a.scratch, b.scratch, 0.5);
    direction.subVectors(a.scratch, b.scratch);
    pose.scale.y = direction.length();
    pose.quaternion.setFromUnitVectors(up, direction.normalize());
    pose.updateMatrix();
    cords.setMatrixAt(i++, pose.matrix);
  }
  cords.instanceMatrix.needsUpdate = true;
  cords.boundingSphere = null;
}
