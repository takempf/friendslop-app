import { describe, expect, it } from "vitest";
import { InputTimeline } from "@/gameplay/player/InputTimeline";
import { createEmptyFrame } from "@/engine/input/actions";
import { PlayerMovement } from "./playerMovement";

describe("player movement commands", () => {
  it("keeps analog magnitude, applies the sprint threshold and clears the toggle on crouch", () => {
    const movement = new PlayerMovement();
    const input = new InputTimeline(0);
    const frame = createEmptyFrame();
    const step = () => movement.step(input.consume(), true, 0);
    frame.moveY = -0.1;
    input.sample(5, frame, [{ time: 4, action: "sprint", down: true }]);
    expect(step().z).toBeCloseTo(-0.425);
    expect(movement.sprinting).toBe(false);
    frame.moveY = -0.5;
    input.sample(20, frame);
    expect(step().z).toBeCloseTo(-3.1875);
    input.sample(40, frame, [
      { time: 36, action: "sprint", down: false },
      { time: 37, action: "sprint", down: true },
      { time: 39, action: "sprint", down: false },
    ]);
    expect(step().z).toBeCloseTo(-3.1875);
    input.sample(52, frame, [{ time: 52, action: "crouch", down: true }]);
    expect(step().z).toBeCloseTo(-1.0625);
    expect(movement.crouching).toBe(true);
    input.sample(68, frame, [{ time: 68, action: "crouch", down: false }]);
    expect(step().z).toBeCloseTo(-2.125);
    expect(movement.sprinting).toBe(false);
  });
  it("performs a same-tick hop once and leaves airborne velocity to physics", () => {
    const movement = new PlayerMovement();
    const input = new InputTimeline(0);
    const frame = createEmptyFrame();
    input.sample(7, frame, [
      { time: 2, action: "jump", down: true },
      { time: 7, action: "jump", down: false },
    ]);
    const hop = movement.step(input.consume(), true, 0);
    expect(hop.y).toBeCloseTo(4.4 * 0.35);
    expect(movement.step(input.consume(), false, hop.y).y).toBe(hop.y);
    input.sample(35, frame, [{ time: 35, action: "jump", down: true }]);
    expect(movement.step(input.consume(), false, -1).y).toBe(-1);
    input.cancel();
    expect(movement.step(input.consume(), true, 0).y).toBe(0);
  });
});
