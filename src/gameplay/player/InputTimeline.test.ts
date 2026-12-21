import { describe, expect, it } from "vitest";
import { createEmptyFrame } from "@/engine/input/actions";
import { InputManager } from "@/engine/input/InputManager";
import { InputTimeline } from "./InputTimeline";

describe("physics input timeline", () => {
  it("orders late deliveries by time, preserves ties and retains future input", () => {
    const timeline = new InputTimeline(1000);
    const frame = createEmptyFrame();
    timeline.sample(1010, frame, [
      { time: 1009, action: "interact", down: true },
      { time: 1009, action: "interact", down: false },
    ]);
    const jump = { time: 1006, action: "jump" as const, down: true };
    timeline.sample(1035, frame, [
      jump,
      { time: 1009, action: "fire", down: true },
      { time: 1021, action: "jump", down: false },
      { time: 1034, action: "fire", down: false },
    ]);
    jump.down = false;
    const first = timeline.consume();
    const second = timeline.consume();
    const third = timeline.consume();
    expect(first.transitions.map((edge) => [edge.action, edge.down])).toEqual([
      ["jump", true],
      ["interact", true],
      ["interact", false],
      ["fire", true],
    ]);
    expect(first.frame.buttons).toMatchObject({
      jump: true,
      interact: false,
      fire: true,
    });
    expect(second.transitions).toEqual([
      { time: 1021, action: "jump", down: false },
    ]);
    expect(second.frame.buttons).toMatchObject({ jump: false, fire: true });
    expect(third.transitions).toEqual([
      { time: 1034, action: "fire", down: false },
    ]);
    expect(third.frame.buttons.fire).toBe(false);
    expect(timeline.consume().transitions).toEqual([]);
  });

  it("applies angular deltas once and integrates explicit rates only while active", () => {
    const timeline = new InputTimeline(0);
    const sample = {
      ...createEmptyFrame(),
      moveX: 0.6,
      yawRate: 2,
      pitchRate: -1,
      lookYaw: 0.25,
    };
    timeline.sample(5, sample);
    sample.lookYaw = 0.1;
    sample.yawRate = -1;
    sample.pitchRate = 0;
    timeline.sample(25, sample);
    sample.lookYaw = 99;
    sample.moveX = 0;
    const a = timeline.consume().frame;
    const b = timeline.consume().frame;
    const c = timeline.consume().frame;
    expect(a.lookYaw).toBeCloseTo(0.25 + 2 * (1 / 60 - 0.005), 12);
    expect(b.lookYaw).toBeCloseTo(
      0.1 + 2 * (0.025 - 1 / 60) - (2 / 60 - 0.025),
      12,
    );
    expect(c.lookYaw).toBeCloseTo(-1 / 60, 12);
    expect(a.lookPitch + b.lookPitch + c.lookPitch).toBeCloseTo(-0.02, 12);
    expect(c.moveX).toBe(0.6);
    timeline.cancel();
    expect(timeline.consume().frame).toEqual(createEmptyFrame());
  });

  it("keeps polled input at observation time, leaves menu actions local and drops a cancelled release", () => {
    const timeline = new InputTimeline(500);
    let held = true;
    const manager = new InputManager([
      {
        id: "gamepad",
        connect: () => () => {},
        reset() {},
        sample(frame) {
          frame.buttons.chargeThrow = held;
          frame.buttons.menu = true;
          frame.moveY = 0.75;
          frame.lookPitch = 0.1;
        },
      },
    ]);
    const stop = manager.observe(timeline);
    manager.update(0.035, 535);
    expect(manager.justPressed("menu")).toBe(true);
    expect(timeline.consume().frame).toEqual(createEmptyFrame());
    expect(timeline.consume().frame).toEqual(createEmptyFrame());
    const press = timeline.consume();
    expect(press.frame).toMatchObject({
      moveY: 0.75,
      lookPitch: 0.1,
      buttons: { menu: false, chargeThrow: true },
    });
    expect(press.transitions).toEqual([
      { action: "chargeThrow", down: true, time: 535 },
    ]);
    held = false;
    manager.update(0.02, 555);
    manager.reset();
    expect(timeline.consume()).toMatchObject({
      cancelled: true,
      transitions: [],
      frame: createEmptyFrame(),
    });
    expect(timeline.consume().cancelled).toBe(false);
    stop();
    held = true;
    manager.update(0.04, 595);
    expect(timeline.consume().frame).toEqual(createEmptyFrame());
  });

  it("discards the whole gesture on overflow and only accepts a fresh press", () => {
    const timeline = new InputTimeline(0);
    const frame = createEmptyFrame();
    timeline.sample(1, frame, [{ time: 1, action: "chargeThrow", down: true }]);
    expect(timeline.consume().frame.buttons.chargeThrow).toBe(true);
    for (let i = 0; i < 128; i++) {
      timeline.sample(18, frame, [
        { time: 18, action: "jump", down: i % 2 === 0 },
      ]);
    }
    timeline.sample(19, frame, [
      { time: 19, action: "chargeThrow", down: false },
    ]);
    expect(timeline.consume()).toMatchObject({
      cancelled: true,
      transitions: [],
      frame: createEmptyFrame(),
    });
    const fresh = { time: 35, action: "chargeThrow" as const, down: true };
    timeline.sample(35, frame, [fresh]);
    expect(timeline.consume()).toMatchObject({
      cancelled: false,
      transitions: [fresh],
    });
  });

  it("rebases only time dropped by Rapier and rejects delayed pre-resume input", () => {
    const timeline = new InputTimeline(0);
    const sample = createEmptyFrame();
    timeline.sample(10, sample, [{ time: 5, action: "interact", down: true }]);
    // Ten milliseconds are already in the accumulator. Rapier processes 500
    // milliseconds of this two-second gap, retaining the same remainder.
    timeline.sample(
      2010,
      { ...sample, lookPitch: 1 },
      [{ time: 800, action: "fire", down: true }],
      2,
    );
    const catchUp = Array.from({ length: 30 }, () => timeline.consume());
    expect(catchUp[0].cancelled).toBe(true);
    expect(
      catchUp.every((c) => !c.transitions.length && c.frame.lookPitch === 0),
    ).toBe(true);
    expect(catchUp.at(-1)?.deadlineMs).toBeCloseTo(2000);
    const fresh = { time: 2012, action: "jump" as const, down: true };
    timeline.sample(
      2020,
      sample,
      [{ time: 900, action: "fire", down: true }, fresh],
      0.01,
    );
    const next = timeline.consume();
    expect(next.deadlineMs).toBeCloseTo(2000 + 1000 / 60);
    expect(next.transitions).toEqual([fresh]);
  });
});
