import RAPIER from "@dimforge/rapier3d-compat";
import { InstancedMesh, LatheGeometry, Matrix4, Vector3 } from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { gameConfig } from "@/config";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import {
  BALL_RADIUS,
  NET_ANCHOR_DROP,
  NET_LOOPS,
  RIM_CENTERLINE,
} from "@/constants/basketball";
import {
  createNet,
  stepNet,
  drawNet,
  NET_HEIGHT,
  CORD_COUNT,
  cordProfile,
} from "./net";

const rim: [number, number, number] = [0, 3, 0];
const deflection = gameConfig.funnelStrength;

beforeAll(async () => {
  await RAPIER.init();
});

// Start at rim height and measure once the entire ball clears the skirt.
function drop(speed: number, x = 0, vx = 0, spin = 0) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS_STEP;
  const net = createNet();
  const ball = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, rim[1], 0)
      .setLinvel(vx, -speed, 0)
      .setAngvel({ x: 0, y: 0, z: spin })
      .setLinearDamping(0.07),
  );
  world.createCollider(
    RAPIER.ColliderDesc.ball(BALL_RADIUS).setMass(0.62),
    ball,
  );
  const skirt = net.knots.slice(-NET_LOOPS);
  let swing = 0,
    opening = 0;
  const exit = rim[1] - NET_HEIGHT - BALL_RADIUS - 0.02;
  try {
    for (let i = 0; i < 60; i++) {
      world.step();
      stepNet(net, PHYSICS_STEP, rim, [ball], deflection);
      const offset = skirt.reduce((sum, k) => sum + k.point.x, 0) / NET_LOOPS;
      swing = Math.max(swing, offset);
      opening = Math.max(
        opening,
        ...skirt.map((k) => Math.hypot(k.point.x, k.point.z)),
      );
      if (ball.translation().y <= exit)
        return {
          velocity: ball.linvel(),
          spin: ball.angvel().z,
          swing,
          opening,
        };
    }
    throw Error("Ball stuck in the net");
  } finally {
    world.free();
  }
}

describe("basketball net", () => {
  it("opens around a swish, slows the ball and releases even a gentle drop", () => {
    const { opening, velocity } = drop(6);
    expect(opening).toBeGreaterThan(BALL_RADIUS - 0.005);
    expect(-velocity.y).toBeGreaterThan(2);
    expect(-velocity.y).toBeLessThan(3.7);
    expect(Math.hypot(velocity.x, velocity.z)).toBeLessThan(0.02);
    expect(-drop(0.5).velocity.y).toBeGreaterThan(0.5);
    expect(-drop(12).velocity.y).toBeLessThan(8);
  });

  it("swings with an angled make and absorbs lateral momentum", () => {
    const { swing, velocity } = drop(6, -0.04, 3);
    expect(swing).toBeGreaterThan(0.04);
    expect(Math.abs(velocity.x)).toBeLessThan(1);
    expect(velocity.y).toBeLessThan(-0.5);
  });

  it("lets an outside brush slide past without pulling the miss through", () => {
    const brush = drop(6, 0.31);
    const miss = drop(6, 0.4);
    expect(brush.velocity.x).toBeGreaterThan(0);
    expect(-brush.velocity.y).toBeGreaterThan(-miss.velocity.y * 0.8);
    expect(-brush.velocity.y).toBeLessThan(-miss.velocity.y);
    expect(miss.swing).toBeCloseTo(0);
  });

  it("takes more spin off a swish than a brush and leaves a miss alone", () => {
    // No angular air damping in this fixture, so only the net can slow spin.
    const swish = drop(6, 0, 0, 60);
    const brush = drop(6, 0.31, 0, 60);
    const miss = drop(6, 0.4, 0, 60);
    expect(swish.spin).toBeGreaterThan(15);
    expect(swish.spin).toBeLessThan(45);
    expect(brush.spin).toBeGreaterThan(48);
    expect(brush.spin).toBeLessThan(miss.spin);
    expect(miss.spin).toBeCloseTo(60);
    expect(drop(6, 0, 0, -60).spin).toBeCloseTo(-swish.spin);
    expect(drop(6).spin).toBe(0);
  });

  it("slows a ball spinning in place without changing its spin axis", () => {
    const ball = {
      translation: () => ({ x: 0, y: rim[1] - 0.5, z: 0 }),
      linvel: () => ({ x: 0, y: 0, z: 0 }),
      setLinvel: vi.fn(),
      angvel: () => ({ x: 10, y: -20, z: 30 }),
      setAngvel: vi.fn(),
      isDynamic: () => true,
    };
    stepNet(createNet(), PHYSICS_STEP, rim, [ball], deflection);
    expect(ball.setLinvel).not.toHaveBeenCalled();
    const [spin] = ball.setAngvel.mock.calls[0];
    expect(spin.x).toBeGreaterThan(0);
    expect(spin.x).toBeLessThan(10);
    expect(spin.y).toBeCloseTo(-2 * spin.x);
    expect(spin.z).toBeCloseTo(3 * spin.x);
  });

  it("sweeps between ticks, applying drag only on contact", () => {
    const net = createNet();
    const p = new Vector3(0, rim[1] - 0.25, 0);
    const ball = {
      translation: () => p,
      linvel: () => ({ x: 0, y: -28, z: 0 }),
      setLinvel: vi.fn(),
      angvel: () => ({ x: 10, y: 0, z: 0 }),
      setAngvel: vi.fn(),
      isDynamic: () => true,
    };
    stepNet(net, PHYSICS_STEP, rim, [ball], deflection);
    expect(ball.setLinvel).not.toHaveBeenCalled();
    expect(ball.setAngvel).not.toHaveBeenCalled();
    p.y -= 28 * PHYSICS_STEP;
    stepNet(net, PHYSICS_STEP, rim, [ball], deflection);
    expect(ball.setLinvel).toHaveBeenCalledTimes(1);
    expect(ball.setAngvel).toHaveBeenCalledTimes(1);
  });

  it("interpolates each strand with fixed hooks and applies resistance only once per tick", () => {
    const net = createNet();
    const ball = {
      translation: () => ({ x: 0.07, y: 2.65, z: 0 }),
      linvel: () => ({ x: 0, y: -4, z: 0 }),
      setLinvel: vi.fn(),
      angvel: () => ({ x: 0, y: 0, z: 0 }),
      setAngvel: vi.fn(),
      isDynamic: () => true,
    };
    const geometry = new LatheGeometry(cordProfile, 6);
    const cords = new InstancedMesh(geometry, undefined, CORD_COUNT);
    stepNet(net, PHYSICS_STEP, rim, [ball], deflection);
    expect(net.knots.some((k) => k.point.distanceTo(k.rest) > 0.03)).toBe(true);
    for (const { point } of net.knots.slice(0, NET_LOOPS)) {
      expect(point.y).toBeCloseTo(-NET_ANCHOR_DROP, 6);
      expect(Math.hypot(point.x, point.z)).toBeCloseTo(RIM_CENTERLINE, 6);
    }
    const matrix = new Matrix4();
    for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
      drawNet(net, cords, alpha);
      for (const i of [0, CORD_COUNT - 1]) {
        cords.getMatrixAt(i, matrix);
        const { a, b } = net.cords[i];
        for (const [k, y] of [
          [a, 0.5],
          [b, -0.5],
        ] as const) {
          const expected = new Vector3().lerpVectors(
            k.previous,
            k.point,
            alpha,
          );
          const end = new Vector3(0, y, 0).applyMatrix4(matrix);
          expect(end.distanceTo(expected)).toBeLessThan(1e-6);
        }
      }
    }
    expect(ball.setLinvel).toHaveBeenCalledTimes(1);
    cords.dispose();
    geometry.dispose();
  });

  it("reacts to a kinematic ball without changing its velocity, then settles and sleeps", () => {
    const net = createNet();
    const ball = {
      translation: () => ({ x: 0.07, y: 2.7, z: 0 }),
      linvel: () => ({ x: 0, y: -4, z: 0 }),
      setLinvel: vi.fn(),
      angvel: () => ({ x: 0, y: 10, z: 0 }),
      setAngvel: vi.fn(),
      isDynamic: () => false,
    };
    expect(stepNet(net, PHYSICS_STEP, rim, [], deflection)).toBe(false);
    expect(stepNet(net, PHYSICS_STEP, rim, [ball], deflection)).toBe(true);
    expect(net.knots.some((k) => k.velocity.x > 0)).toBe(true);
    expect(ball.setLinvel).not.toHaveBeenCalled();
    expect(ball.setAngvel).not.toHaveBeenCalled();
    for (let i = 0; i < 180; i++)
      stepNet(net, PHYSICS_STEP, rim, [], deflection);
    expect(net.asleep).toBe(true);
    expect(net.knots.every((k) => k.rest.equals(k.point))).toBe(true);
  });
});
