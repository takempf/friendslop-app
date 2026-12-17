// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InputManager } from "./InputManager";
import { KeyboardMouseSource } from "./sources/KeyboardMouseSource";
import { setTextInputActive } from "./textInputMode";

function key(code: string, down: boolean, repeat = false) {
  window.dispatchEvent(
    new KeyboardEvent(down ? "keydown" : "keyup", { code, repeat }),
  );
}

describe("input between samples", () => {
  let input: InputManager;
  let disconnect: () => void;

  beforeEach(() => {
    input = new InputManager([new KeyboardMouseSource()]);
    disconnect = input.connect();
    input.update(1 / 60);
  });

  afterEach(() => {
    disconnect();
    setTextInputActive(false);
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      value: null,
    });
  });

  function lock(locked: boolean) {
    Object.defineProperty(document, "pointerLockElement", {
      value: locked ? document.body : null,
      configurable: true,
    });
    document.dispatchEvent(new Event("pointerlockchange"));
  }

  function actions() {
    return input.transitions.map(({ action, down }) => [action, down]);
  }

  it("reports both edges of a complete E tap exactly once", () => {
    key("KeyE", true);
    key("KeyE", false);
    input.update(1 / 60);
    expect(input.justPressed("interact")).toBe(true);
    expect(input.justReleased("interact")).toBe(true);
    expect(input.pressed("interact")).toBe(false);
    input.update(1 / 60);
    expect(input.justPressed("interact")).toBe(false);
    expect(input.justReleased("interact")).toBe(false);
  });

  it("cancels a held charge on blur without a release", () => {
    key("KeyQ", true);
    input.update(1 / 60);
    expect(input.pressed("chargeThrow")).toBe(true);
    window.dispatchEvent(new Event("blur"));
    input.update(1 / 60);
    expect(input.pressed("chargeThrow")).toBe(false);
    expect(input.justReleased("chargeThrow")).toBe(false);
  });

  it("keeps keyboard and mouse in dispatch order, ignoring repeated downs", () => {
    lock(true);
    key("KeyE", true);
    key("KeyE", true, true);
    key("KeyE", true);
    key("KeyE", false);
    window.dispatchEvent(new MouseEvent("mousedown", { button: 0 }));
    window.dispatchEvent(new MouseEvent("mouseup", { button: 0 }));
    key("KeyE", true);
    key("KeyE", false);
    input.update(1 / 30);
    expect(actions()).toEqual([
      ["interact", true],
      ["interact", false],
      ["fire", true],
      ["fire", false],
      ["interact", true],
      ["interact", false],
    ]);
    expect(input.transitions.every(({ time }) => Number.isFinite(time))).toBe(
      true,
    );
  });

  it("keeps aim active until the final alias is released", () => {
    lock(true);
    key("KeyF", true);
    window.dispatchEvent(new MouseEvent("mousedown", { button: 2 }));
    key("KeyF", false);
    input.update(1 / 60);
    expect(actions()).toEqual([["aim", true]]);
    window.dispatchEvent(new MouseEvent("mouseup", { button: 2 }));
    input.update(1 / 60);
    expect(actions()).toEqual([["aim", false]]);
  });

  it("discards queued clicks on lock loss and ignores stale keyboard repeats after chat", () => {
    lock(true);
    window.dispatchEvent(new MouseEvent("mousedown", { button: 0 }));
    lock(false);
    input.update(1 / 60);
    expect(actions()).toEqual([]);
    key("KeyQ", true);
    input.update(1 / 60);
    setTextInputActive(true);
    key("KeyE", true);
    setTextInputActive(false);
    key("KeyQ", true, true);
    key("KeyQ", false);
    input.update(1 / 60);
    expect(actions()).toEqual([]);
  });

  it("preserves a logical hold across overlapping keyboard and gamepad input", () => {
    let held = true;
    input.registerSource({
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.buttons.interact = held;
      },
    });
    input.update(1 / 60);
    expect(actions()).toEqual([["interact", true]]);
    key("KeyE", true);
    key("KeyE", false);
    input.update(1 / 60);
    expect(actions()).toEqual([]);
    held = false;
    input.update(1 / 60);
    expect(actions()).toEqual([["interact", false]]);
  });

  it("requires neutral on a held pad button after a menu, while Start still works", () => {
    let held = true;
    let start = false;
    input.registerSource({
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.buttons.chargeThrow = held;
        frame.buttons.menu = start;
        frame.lookYaw = 1;
      },
    });
    input.update(1 / 60);
    expect(input.pressed("chargeThrow")).toBe(true);
    input.setGameplayActive(false);
    start = true;
    input.update(1 / 60);
    expect(actions()).toEqual([["menu", true]]);
    expect(input.getFrame().lookYaw).toBe(0);
    input.setGameplayActive(true);
    input.update(1 / 60);
    expect(actions()).toEqual([]);
    held = start = false;
    input.update(1 / 60);
    expect(actions()).toEqual([]);
    held = true;
    input.update(1 / 60);
    expect(actions()).toEqual([["chargeThrow", true]]);
  });

  it("leaves Escape to menu popups without queuing a return to play", () => {
    input.setGameplayActive(false);
    key("Escape", true);
    key("Escape", false);
    input.update(1 / 60);
    expect(actions()).toEqual([]);
    input.setGameplayActive(true);
    key("Escape", true);
    input.update(1 / 60);
    expect(input.justPressed("menu")).toBe(true);
  });

  it("keeps Space available for menu controls and suppresses queued game actions", () => {
    input.setGameplayActive(false);
    const space = new KeyboardEvent("keydown", {
      code: "Space",
      cancelable: true,
    });
    window.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    key("KeyE", true);
    input.setGameplayActive(true);
    key("KeyE", false);
    input.update(1 / 60);
    expect(actions()).toEqual([]);
  });

  it("drops queued input when the document is hidden", () => {
    key("KeyE", true);
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      input.update(1 / 60);
      expect(actions()).toEqual([]);
    } finally {
      Reflect.deleteProperty(document, "hidden");
    }
  });

  it("cancels an overflowing history and accepts a fresh gesture", () => {
    for (let i = 0; i < 64; i++) {
      key("KeyE", true);
      key("KeyE", false);
    }
    key("KeyQ", true);
    input.update(1 / 30);
    expect(actions()).toEqual([]);
    key("KeyQ", false);
    key("KeyE", true);
    input.update(1 / 60);
    expect(actions()).toEqual([["interact", true]]);
  });
});
