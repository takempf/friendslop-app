// @vitest-environment happy-dom
import { it, expect, vi } from "vitest";
import { InputManager } from "./InputManager";
import { TouchSource } from "./sources/TouchSource";
import { InputTimeline } from "@/gameplay/player/InputTimeline";
import { listenForInterruptions } from "./interruption";
import { GamepadSource } from "./sources/GamepadSource";
import { KeyboardMouseSource } from "./sources/KeyboardMouseSource";
import { rebind, keyboard, hint, resetPreferences } from "./preferences";
it.each([true, false])(
  "uses two thumbs with fixed contact roles and cancellation %s",
  (cancel) => {
    const touch = new TouchSource(),
      input = new InputManager([touch]),
      timeline = new InputTimeline(0);
    const stop = input.connect();
    input.observe(timeline);
    touch.begin(11, "move", 100, 200, 1);
    touch.move(11, 100, 150, 3);
    touch.begin(12, "chargeThrow", 500, 190, 5);
    touch.move(12, 370, 180, 8);
    input.update(0.016, 16);
    const start = timeline.consume();
    expect(start.frame.moveY).toBe(-1);
    expect(start.frame.lookYaw).toBeGreaterThan(0.6);
    expect(start.frame.buttons.chargeThrow).toBe(true);
    expect(input.getActiveDevice()).toBe("touch");
    touch.move(11, 600, 200, 17);
    touch.move(12, 20, 200, 18);
    if (cancel) touch.cancel(12);
    else touch.end(12, 23);
    input.update(0.016, 32);
    const next = timeline.consume();
    expect(next.cancelled).toBe(cancel);
    expect(
      next.transitions.filter((e) => e.action === "chargeThrow" && !e.down),
    ).toHaveLength(cancel ? 0 : 1);
    if (!cancel) expect(next.frame.moveX).toBe(1);
    stop();
  },
);
it("uses a rebound interaction from the live keyboard source", () => {
  const input = new InputManager([
    new KeyboardMouseSource({ bindings: keyboard }),
  ]);
  const stop = input.connect();
  expect(rebind("interact", "KeyJ")).toBe("");
  expect(hint("interact", "keyboard")).toBe("J");
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyJ" }));
  input.update(0.016);
  expect(input.justPressed("interact")).toBe(true);
  stop();
  resetPreferences();
});
it("cancels held triggers during context loss until explicit resume and neutral", () => {
  const canvas = document.createElement("canvas"),
    graphics = vi.fn();
  let pressed = true;
  const pad = new GamepadSource({
    getGamepads: () => [
      {
        connected: true,
        mapping: "standard",
        id: "pad",
        axes: [],
        buttons: Array.from({ length: 10 }, (_, i) => ({
          pressed: i === 7 && pressed,
          value: 0,
        })),
      } as unknown as Gamepad,
    ],
  });
  const input = new InputManager([pad]),
    timeline = new InputTimeline(0);
  input.observe(timeline);
  const stop = input.connect();
  const menu = vi.fn(() => input.setGameplayActive(false));
  const detach = listenForInterruptions(canvas, menu, graphics);
  input.update(0.016, 16);
  expect(timeline.consume().frame.buttons.chargeThrow).toBe(true);
  expect(
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
  ).toBe(false);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(graphics.mock.calls).toEqual([[true], [false]]);
  input.update(0.016, 32);
  const interrupted = timeline.consume();
  expect(interrupted.cancelled).toBe(true);
  expect(interrupted.transitions).toEqual([]);
  input.setGameplayActive(true);
  input.update(0.016, 48);
  expect(input.pressed("fire")).toBe(false);
  pressed = false;
  input.update(0.016, 64);
  pressed = true;
  input.update(0.016, 80);
  expect(input.justPressed("fire")).toBe(true);
  for (const name of ["blur", "orientationchange", "gamepaddisconnected"])
    window.dispatchEvent(new Event(name));
  expect(menu).toHaveBeenCalledTimes(4);
  detach();
  window.dispatchEvent(new Event("blur"));
  expect(menu).toHaveBeenCalledTimes(4);
  stop();
});
