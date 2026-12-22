import { expect, it, onTestFinished } from "vitest";
import {
  PlayerMovement,
  SPRINT_SPEED,
  WALK_SPEED,
} from "@/gameplay/player/playerMovement";
import { InputTimeline } from "@/gameplay/player/InputTimeline";
import { createEmptyFrame } from "./actions";
import { InputManager } from "./InputManager";
import { TouchSource } from "./sources/TouchSource";
import { TiltLook } from "./tiltLook";

function setup() {
  const touch = new TouchSource();
  const input = new InputManager([touch]);
  const timeline = new InputTimeline(0);
  const player = new PlayerMovement();
  onTestFinished(input.connect());
  onTestFinished(input.observe(timeline));
  let frame = 0;
  const step = () => {
    input.update(1 / 60, ++frame * 16);
    return player.step(timeline.consume(), true, 0);
  };
  return { touch, input, player, step };
}

it("walks, sprints diagonally, eases off and stops while holding the trigger", () => {
  const { touch, input, player, step } = setup();
  touch.begin(1, "move", 100, 100, 1);
  touch.begin(2, "fire", 500, 200, 2);
  touch.move(1, 100, 70, 5);
  expect(step().z).toBeCloseTo((-WALK_SPEED * (0.6 - 0.16)) / 0.84);
  expect(input.justPressed("fire")).toBe(true);
  touch.move(1, 140, 60, 20);
  touch.move(2, 510, 220, 22);
  const v = step();
  expect(v.x).toBeCloseTo(SPRINT_SPEED / Math.SQRT2);
  expect(v.z).toBeCloseTo(-v.x);
  expect(input.getFrame().lookYaw).toBeCloseTo(-0.05);
  expect(input.pressed("fire")).toBe(true);
  touch.move(1, 100, 140, 40);
  step();
  expect(player.sprinting).toBe(true);
  touch.move(1, 100, 130, 55);
  expect(step().z).toBeGreaterThan(0);
  expect(player.sprinting).toBe(false);
  touch.move(1, 100, 100, 72);
  touch.end(1, 75);
  expect(step()).toEqual({ x: 0, y: 0, z: 0 });
  expect(input.pressed("fire")).toBe(true);
  touch.end(2, 90);
  step();
  expect(input.justReleased("fire")).toBe(true);
});

it("turns a short stick tap with slight wobble into one full jump between samples", () => {
  const { touch, input, step } = setup();
  touch.begin(1, "move", 100, 100, 1);
  touch.move(1, 104, 102, 8);
  touch.end(1, 15, 102, 100);
  expect(step()).toEqual({ x: 0, y: 4.4, z: 0 });
  expect(input.justPressed("jump")).toBe(true);
  expect(input.justReleased("jump")).toBe(true);
  expect(step().y).toBe(0);
});

it("excludes long presses, off-stick taps, quick swipes, drags back and cancelled gestures", () => {
  const { touch, input } = setup();
  touch.begin(1, "move", 0, 0, 0);
  touch.end(1, 250);
  touch.begin(2, "move", 0, 0, 300, false);
  touch.end(2, 340);
  touch.begin(3, "move", 0, 0, 400);
  touch.end(3, 420, 0, 30);
  touch.begin(4, "move", 0, 0, 500);
  touch.move(4, 15, 0, 520);
  touch.move(4, 0, 0, 570);
  touch.end(4, 600);
  input.update(1 / 60, 605);
  expect(input.justPressed("jump")).toBe(false);
  touch.begin(5, "move", 0, 0, 700);
  touch.move(5, 80, 0, 704);
  input.update(1 / 60, 710);
  expect(input.pressed("sprint")).toBe(true);
  touch.cancel(5);
  touch.end(5, 720);
  input.update(1 / 60, 725);
  expect(input.transitions).toEqual([]);
  expect(input.getFrame()).toEqual(createEmptyFrame());
});

it.each([
  [0, -3, 7, 6],
  [90, 7, 3, 6],
  [180, 3, -7, 6],
  [270, -7, -3, 6],
  [-90, 7, 3, -6],
])("maps tilt in screen coordinates at %i degrees", (angle, x, y, z) => {
  const tilt = new TiltLook();
  const frame = createEmptyFrame();
  const sign = Math.sign(z);
  const a = (angle * Math.PI) / 180;
  tilt.read(
    { x: sign * 5 * Math.sin(a), y: sign * 5 * Math.cos(a), z: sign * 8.5 },
    angle,
    0,
  );
  tilt.sample(frame, 1 / 60, 1, 10);
  expect(frame).toEqual(createEmptyFrame());
  tilt.read({ x, y, z }, angle, 100);
  tilt.sample(frame, 1 / 60, 1, 105);
  expect(frame.lookYaw).toBeLessThan(0);
  expect(frame.lookPitch).toBeGreaterThan(0);
  tilt.read({ x, y, z }, angle + 90, 110);
  const turned = createEmptyFrame();
  tilt.sample(turned, 1 / 60, 1, 120);
  expect(turned).toEqual(createEmptyFrame());
});

it("ignores noise, bad data and stale readings, and recalibrates without a camera snap", () => {
  const tilt = new TiltLook();
  const frame = createEmptyFrame();
  expect(tilt.read(null, 0, 1)).toBe(false);
  expect(tilt.read({ x: 0, y: null, z: 9 }, 0, 2)).toBe(false);
  expect(tilt.read({ x: 18, y: 0, z: 0 }, 0, 3)).toBe(false);
  tilt.read({ x: 0, y: 0, z: 9.8 }, 0, 4);
  tilt.read({ x: 0.2, y: 0.2, z: 9.8 }, 0, 100);
  tilt.sample(frame, 1 / 30, 1, 110);
  expect(frame).toEqual(createEmptyFrame());
  tilt.read({ x: 5, y: 0, z: 8.5 }, 0, 200);
  tilt.sample(frame, 1 / 30, 1, 550);
  expect(frame).toEqual(createEmptyFrame());
  tilt.read({ x: 5, y: 0, z: 8.5 }, 0, 560);
  tilt.sample(frame, 1 / 30, 1, 565);
  expect(frame).toEqual(createEmptyFrame());
});

it.each([30, 60, 120])(
  "turns at the same speed over one second at %i Hz",
  (fps) => {
    const tilt = new TiltLook();
    const frame = createEmptyFrame();
    tilt.read({ x: 0, y: 0, z: 9.8 }, 0, 0);
    for (let i = 0; i < fps; i++) {
      const time = 200 + (i * 1000) / fps;
      tilt.read({ x: 5, y: 0, z: 8.5 }, 0, time);
      tilt.sample(frame, 1 / fps, 0.5, time);
    }
    expect(frame.lookYaw).toBeCloseTo(2.9 * 0.5);
    expect(frame.lookPitch).toBe(0);
  },
);
