import * as THREE from "three";
import type { RapierRigidBody } from "@react-three/rapier";
import { RIM_RADIUS, BALL_RADIUS, BALL_COUNT } from "@/constants/basketball";

const NUM_RINGS = 8;
export const NET_HEIGHT = 0.375;
const RING_SPACING = NET_HEIGHT / (NUM_RINGS - 1);
const TOP_RADIUS = RIM_RADIUS;
const BOTTOM_RADIUS = 0.1;
const LOOPS = 12;
export const CORD_COUNT = 2 * LOOPS * (NUM_RINGS - 1);

// The ends flare into small knots where adjacent cords meet. Each lathed
// cord has unit length between knots, with a little overlap to close joins.
export const cordProfile = [
  new THREE.Vector2(0, -0.565),
  new THREE.Vector2(0.0065, -0.51),
  new THREE.Vector2(0.0039, -0.41),
  new THREE.Vector2(0.0039, 0.41),
  new THREE.Vector2(0.0065, 0.51),
  new THREE.Vector2(0, 0.565),
];

// A hanging net is motionless for most of a session. Once it has been still for
// this many consecutive steps the spring solve, the cord transforms and the
// GPU upload are all skipped until a ball comes back.
// The window is long enough that the apex of a swing (where velocity briefly
// passes through zero) can't be mistaken for rest.
const REST_STEPS = 10;
const REST_SPEED = 1e-3; // m/s
const REST_SPEED_SQ = REST_SPEED * REST_SPEED;
const REST_RADIUS_DELTA = 1e-4; // metres

interface RingState {
  center: THREE.Vector3;
  previousCenter: THREE.Vector3;
  previousRadius: number;
  velocity: THREE.Vector3;
  naturalRadius: number;
  currentRadius: number;
  radiusVelocity: number;
}

type Ball = Pick<
  RapierRigidBody,
  "translation" | "linvel" | "isDynamic" | "setLinvel"
>;
export function createNet() {
  const rings: RingState[] = [];
  // Offset alternating rows by half a loop. Every knot connects to the two
  // below it, leaving open diamonds without horizontal or vertical wires.
  const knots = Array.from({ length: NUM_RINGS * LOOPS }, (_, i) => {
    const angle =
      (((i % LOOPS) + (Math.floor(i / LOOPS) % 2) * 0.5) * 2 * Math.PI) / LOOPS;
    return {
      radial: new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)),
      point: new THREE.Vector3(),
    };
  });
  for (let i = 0; i < NUM_RINGS; i++) {
    const naturalRadius = THREE.MathUtils.lerp(
      TOP_RADIUS,
      BOTTOM_RADIUS,
      i / (NUM_RINGS - 1),
    );
    rings.push({
      center: new THREE.Vector3(0, -i * RING_SPACING, 0), // Relative to top of net
      previousCenter: new THREE.Vector3(0, -i * RING_SPACING, 0),
      previousRadius: naturalRadius,
      velocity: new THREE.Vector3(),
      naturalRadius,
      currentRadius: naturalRadius,
      radiusVelocity: 0,
    });
  }

  return {
    rings,
    knots,
    pose: new THREE.Object3D(),
    restSteps: 0,
    force: new THREE.Vector3(),
    direction: new THREE.Vector3(),
  };
}

type Net = ReturnType<typeof createNet>;
export function stepNet(
  net: Net,
  dt: number,
  [x, y, z]: [number, number, number],
  balls: readonly (Ball | null)[],
): boolean {
  const { rings, force, direction } = net;
  if (net.restSteps >= REST_STEPS) {
    let nearby = false;
    for (let i = 0; i < BALL_COUNT; i++) {
      const ball = balls[i];
      if (!ball) continue;
      const pos = ball.translation();
      if (
        pos.y - y > -NET_HEIGHT - BALL_RADIUS &&
        pos.y - y < BALL_RADIUS &&
        Math.hypot(pos.x - x, pos.z - z) < TOP_RADIUS * 1.5 + BALL_RADIUS
      ) {
        nearby = true;
        break;
      }
    }
    if (!nearby) return false;
    net.restSteps = 0;
  }
  for (const ring of rings) {
    ring.previousCenter.copy(ring.center);
    ring.previousRadius = ring.currentRadius;
  }
  // Reset top ring (anchored to rim)
  rings[0].center.set(0, 0, 0);
  rings[0].velocity.set(0, 0, 0);
  rings[0].currentRadius = rings[0].naturalRadius;

  // 1. Apply spring forces between rings
  const springK = 300;
  const damping = 28;

  for (let i = 1; i < NUM_RINGS; i++) {
    const ring = rings[i];
    const above = rings[i - 1];

    // Pull towards the ring above, then back to the net's center line.
    force.subVectors(above.center, ring.center);
    force.y -= RING_SPACING;
    force.multiplyScalar(springK);
    force.y -= 20;
    direction.set(0, -i * RING_SPACING, 0).sub(ring.center);
    force.addScaledVector(direction, springK * 0.5);
    force.addScaledVector(ring.velocity, -damping);
    ring.velocity.addScaledVector(force, dt);
    ring.center.addScaledVector(ring.velocity, dt);
    // Radius spring
    const rForce =
      (ring.naturalRadius - ring.currentRadius) * springK * 0.5 -
      ring.radiusVelocity * damping;
    ring.radiusVelocity += rForce * dt;
    ring.currentRadius += ring.radiusVelocity * dt;
  }

  // A ball can touch several rings but receives resistance only once per tick.
  for (let i = 0; i < BALL_COUNT; i++) {
    const ball = balls[i];
    if (!ball) continue;
    const pos = ball.translation();
    const localY = pos.y - y;
    if (localY <= -NET_HEIGHT - BALL_RADIUS || localY >= BALL_RADIUS) continue;
    const vel = ball.linvel();
    let interacting = false;
    for (let j = 1; j < NUM_RINGS; j++) {
      const ring = rings[j];
      const dy = localY - ring.center.y;
      if (Math.abs(dy) >= BALL_RADIUS) continue;
      const dx = pos.x - x - ring.center.x;
      const dz = pos.z - z - ring.center.z;
      const distance = Math.sqrt(dx * dx + dz * dz);
      if (distance > ring.naturalRadius * 1.5 + BALL_RADIUS) continue;
      const halfChord = Math.sqrt(BALL_RADIUS * BALL_RADIUS - dy * dy);
      if (distance < ring.naturalRadius) {
        const radius = distance + halfChord;
        if (radius > ring.currentRadius) {
          ring.currentRadius = radius;
          ring.radiusVelocity = 0;
        }
        // Drag the net along as the ball passes through it.
        direction.set(dx, 0, dz).normalize();
        ring.velocity.addScaledVector(direction, 60 * dt);
        ring.velocity.addScaledVector(vel, 3 * dt);
      } else {
        // A glancing contact pushes the ring away from the ball.
        const overlap = ring.currentRadius - (distance - halfChord);
        if (overlap <= 0) continue;
        direction.set(-dx, 0, -dz).normalize();
        ring.velocity.addScaledVector(direction, overlap * 120 * dt);
        ring.velocity.addScaledVector(vel, 1.5 * dt);
      }
      interacting = true;
    }

    // Kinematic replicas and held balls can deform the net, but their
    // velocities belong to the remote owner or the hand controller.
    if (interacting && vel.y < 0 && ball.isDynamic()) {
      const depth = THREE.MathUtils.clamp(-localY / NET_HEIGHT, 0, 1);
      const factor = 1 - Math.min(0.99, 8 * depth * dt);
      ball.setLinvel(
        { x: vel.x * factor, y: vel.y * factor, z: vel.z * factor },
        true,
      );
    }
  }
  // 3. Track whether the net has come to rest
  let settled = true;
  for (let i = 1; i < NUM_RINGS; i++) {
    const ring = rings[i];
    if (
      ring.velocity.lengthSq() > REST_SPEED_SQ ||
      Math.abs(ring.radiusVelocity) > REST_SPEED ||
      Math.abs(ring.currentRadius - ring.naturalRadius) > REST_RADIUS_DELTA
    ) {
      settled = false;
      break;
    }
  }
  net.restSteps = settled ? net.restSteps + 1 : 0;

  return true;
}

const up = new THREE.Vector3(0, 1, 0);

export function drawNet(net: Net, cords: THREE.InstancedMesh, alpha: number) {
  const { rings, knots, pose, direction } = net;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    const radius = THREE.MathUtils.lerp(
      ring.previousRadius,
      ring.currentRadius,
      alpha,
    );
    for (let j = 0; j < LOOPS; j++) {
      const { point, radial } = knots[i * LOOPS + j];
      point
        .lerpVectors(ring.previousCenter, ring.center, alpha)
        .addScaledVector(radial, radius);
    }
  }

  let instance = 0;
  for (let i = 0; i < NUM_RINGS - 1; i++) {
    const offset = i % 2 === 0 ? -1 : 1;
    for (let j = 0; j < LOOPS; j++) {
      const top = knots[i * LOOPS + j].point;
      for (let side = 0; side < 2; side++) {
        const next = (j + side * offset + LOOPS) % LOOPS;
        const bottom = knots[(i + 1) * LOOPS + next].point;
        pose.position.lerpVectors(top, bottom, 0.5);
        direction.subVectors(top, bottom);
        pose.scale.y = direction.length();
        pose.quaternion.setFromUnitVectors(up, direction.normalize());
        pose.updateMatrix();
        cords.setMatrixAt(instance++, pose.matrix);
      }
    }
  }
  cords.instanceMatrix.needsUpdate = true;
  cords.boundingSphere = null;
}
