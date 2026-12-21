import { expect, it } from "vitest";
import { Vector3, Quaternion } from "three";
import { frameBlend, MotionHistory, PeerClock } from "./motion";
it.each([30, 60, 120, 144, 240])(
  "matches position and rotation after 0.5 seconds at %i FPS",
  (fps) => {
    const p = new Vector3(),
      q = new Quaternion(),
      end = new Vector3(1, 0, 0),
      target = new Quaternion().setFromAxisAngle(end, 1);
    for (let i = 0; i < fps / 2; i++) {
      p.lerp(end, frameBlend(1 / fps));
      q.slerp(target, frameBlend(1 / fps));
    }
    expect(p.x).toBeCloseTo(1 - 0.8 ** 30, 8);
    expect(q.angleTo(target)).toBeCloseTo(0.8 ** 30, 6);
  },
);
it("rejects reordering and estimates offset independently of one-way delay", () => {
  const clock = new PeerClock();
  clock.observe(2, 1600, 650, [500, 1550]);
  expect(clock.offset(2)).toBe(-1000);
  expect(clock.observe(2, 1590, 660)).toBe(false);
});
it("interpolates angles through wrap, bounds loss and resets for teleports", () => {
  const h = new MotionHistory();
  h.push(0, 0, [0, 0, 0], [0, 3, 0]);
  h.push(50, 50, [1, 0, 0], [0, -3, 0]);
  h.sample(75);
  expect(h.position.x).toBe(0.5);
  expect(Math.abs(h.rotation.y)).toBeCloseTo(1);
  h.sample(500);
  expect(h.position.x).toBe(1);
  h.push(510, 510, [20, 0, 0], [0, 0, 0]);
  h.sample(510);
  expect(h.position.x).toBe(20);
});
