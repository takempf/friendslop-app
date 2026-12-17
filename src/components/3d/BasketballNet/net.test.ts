import { InstancedMesh, LatheGeometry, Matrix4, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import {
  createNet,
  stepNet,
  drawNet,
  NET_HEIGHT,
  CORD_COUNT,
  cordProfile,
} from "./net";

const rim: [number, number, number] = [0, 3, 0];

function fallingBall(dynamic: boolean) {
  return {
    translation: () => ({ x: 0.07, y: 2.7, z: 0 }),
    linvel: () => ({ x: 0, y: -4, z: 0 }),
    setLinvel: vi.fn(),
    isDynamic: () => dynamic,
  };
}
describe("basketball net", () => {
  it("damps a dynamic ball only once, even on contact with multiple rings and extra renders", () => {
    const ball = fallingBall(true);
    const net = createNet();
    const geometry = new LatheGeometry(cordProfile, 6);
    const cords = new InstancedMesh(geometry, undefined, CORD_COUNT);
    stepNet(net, PHYSICS_STEP, rim, [ball]);
    const ring = net.rings[net.rings.length - 1];
    expect(ring.currentRadius).toBeGreaterThan(ring.previousRadius);
    const matrix = new Matrix4();
    for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
      drawNet(net, cords, alpha);
      cords.getMatrixAt(CORD_COUNT - 1, matrix);
      const end = new Vector3(0, -0.5, 0).applyMatrix4(matrix);
      const center = new Vector3().lerpVectors(
        ring.previousCenter,
        ring.center,
        alpha,
      );
      expect(end.distanceTo(center)).toBeCloseTo(
        ring.previousRadius +
          (ring.currentRadius - ring.previousRadius) * alpha,
        6,
      );
      expect(end.y).toBeCloseTo(center.y, 6);
      cords.getMatrixAt(0, matrix);
      expect(new Vector3(0, 0.5, 0).applyMatrix4(matrix).y).toBeCloseTo(0, 6);
    }
    expect(ball.setLinvel).toHaveBeenCalledExactlyOnceWith(
      {
        x: 0,
        y: expect.closeTo(-4 * (1 - (8 * PHYSICS_STEP * 0.3) / NET_HEIGHT)),
        z: 0,
      },
      true,
    );
    cords.dispose();
    geometry.dispose();
  });

  it("sleeps, then reacts to a kinematic ball without changing its velocity", () => {
    const net = createNet();
    for (let step = 0; step < 240; step++) stepNet(net, PHYSICS_STEP, rim, []);
    expect(stepNet(net, PHYSICS_STEP, rim, [])).toBe(false);
    const ball = fallingBall(false);
    expect(stepNet(net, PHYSICS_STEP, rim, [ball])).toBe(true);
    expect(net.rings.some((ring) => ring.velocity.x > 0)).toBe(true);
    expect(ball.setLinvel).not.toHaveBeenCalled();
  });
});
