// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { InputManager } from "@/engine/input/InputManager";
import { touchSource } from "@/engine/input/sources/TouchSource";
import { TouchControls } from "./TouchControls";
import { ControlBindings } from "@/ui/menu/ControlBindings";
import { useTiltLook } from "./useTiltLook";

async function setup(motion: object) {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("DeviceMotionEvent", motion);
  vi.stubGlobal("isSecureContext", true);
  const input = new InputManager([touchSource]);
  const stop = input.connect();
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  function Controls({ active, held }: { active: boolean; held?: string }) {
    const tilt = useTiltLook(active);
    return active ? (
      <TouchControls tilt={tilt} menu={vi.fn()} chat={vi.fn()} held={held} />
    ) : (
      <ControlBindings tilt={tilt} />
    );
  }
  const render = (active: boolean, held?: string) =>
    act(async () => root.render(<Controls active={active} held={held} />));
  onTestFinished(async () => {
    await act(async () => root.unmount());
    node.remove();
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  await render(true, "gun");
  const overlay = node.firstElementChild as HTMLDivElement;
  overlay.setPointerCapture = vi.fn();
  const stick = overlay.querySelector<HTMLDivElement>('[aria-hidden="true"]')!;
  stick.getBoundingClientRect = () => new DOMRect(30, 150, 100, 100);
  const button = (name: string) =>
    Array.from(node.querySelectorAll("button")).find(
      (el) => el.textContent === name,
    )!;
  // Change the option in the menu, then return to the game.
  const toggleTilt = async () => {
    await render(false);
    const option = () =>
      node.querySelector<HTMLElement>('[aria-label="Tilt to look"]')!;
    await act(async () => option().click());
    const checked = option().getAttribute("aria-checked");
    const text = node.textContent;
    await render(true, "gun");
    return { checked, text };
  };
  const light = () =>
    node.querySelector<HTMLButtonElement>('[aria-label^="Tilt look on"]');
  const pointer = (
    kind: string,
    id: number,
    x: number,
    y: number,
    target: HTMLElement = overlay,
  ) => {
    act(() => {
      target.dispatchEvent(
        new PointerEvent("pointer" + kind, {
          bubbles: true,
          pointerType: "touch",
          pointerId: id,
          clientX: x,
          clientY: y,
        }),
      );
    });
  };
  function read(x: number) {
    window.dispatchEvent(
      Object.assign(new Event("devicemotion"), {
        accelerationIncludingGravity: { x, y: 0, z: 9 },
      }),
    );
    input.update(1 / 60);
    return input.getFrame().lookYaw;
  }
  return {
    input,
    read,
    toggleTilt,
    light,
    button,
    render,
    node,
    pointer,
    stick,
  };
}

it("asks from the menu, shows a light that centers the grip and suspends tilt outside play", async () => {
  const requestPermission = vi.fn(async () => "granted");
  const { read, toggleTilt, light, render } = await setup({
    requestPermission,
  });
  expect(light()).toBeNull();
  expect(requestPermission).not.toHaveBeenCalled();
  expect((await toggleTilt()).checked).toBe("true");
  expect(requestPermission).toHaveBeenCalledOnce();
  expect(read(0)).toBe(0);
  vi.advanceTimersByTime(80);
  expect(read(-3)).toBeLessThan(0);
  await act(async () => light()!.click());
  expect(read(-3)).toBe(0);
  vi.advanceTimersByTime(80);
  expect(read(0)).toBeGreaterThan(0);
  await render(false);
  expect(read(-4)).toBe(0);
  vi.advanceTimersByTime(80);
  expect(read(3)).toBe(0);
  await render(true);
  expect(read(3)).toBe(0);
  expect(requestPermission).toHaveBeenCalledOnce();
  expect((await toggleTilt()).checked).toBe("false");
  expect(light()).toBeNull();
  expect(read(0)).toBe(0);
  vi.advanceTimersByTime(80);
  expect(read(3)).toBe(0);
});

it("falls back to swipe look when permission is denied", async () => {
  const { toggleTilt, light, pointer, input, node } = await setup({
    requestPermission: async () => "denied",
  });
  const { checked, text } = await toggleTilt();
  expect(checked).toBe("false");
  expect(text).toContain("Motion access is blocked");
  expect(light()).toBeNull();
  const overlay = node.firstElementChild as HTMLDivElement;
  overlay.setPointerCapture = vi.fn();
  const x = window.innerWidth - 100;
  pointer("down", 1, x, 200, overlay);
  pointer("move", 1, x - 50, 180, overlay);
  input.update(1 / 60);
  expect(input.getFrame().lookYaw).toBeCloseTo(0.25);
  pointer("up", 1, x - 50, 180, overlay);
});

it("leaves tilt off by default and turns it off again on silent devices", async () => {
  const { toggleTilt, light, read, render, node } = await setup({});
  // Drag look is the default even where no permission is needed.
  read(0);
  vi.advanceTimersByTime(80);
  expect(read(-3)).toBe(0);
  await toggleTilt();
  expect(light()).toBeTruthy();
  await act(async () => vi.advanceTimersByTime(2501));
  expect(light()).toBeNull();
  await render(false);
  expect(node.textContent).toContain("no motion sensor");
});

it("emphasizes the action for the current equipment", async () => {
  const { render, node, button } = await setup({});
  const primary = () =>
    Array.from(node.querySelectorAll('[data-action][data-variant="primary"]'));
  expect(primary()).toEqual([button("Fire")]);
  await render(true);
  expect(primary()).toEqual([button("Use")]);
  expect(button("Throw").dataset.action).toBe("chargeThrow");
  for (const held of ["basketball", "prop"]) {
    await render(true, held);
    expect(primary()).toEqual([button("Throw")]);
  }
});

it("releases a dragged shot anywhere without interrupting movement", async () => {
  const { render, node, button, pointer, input } = await setup({});
  await render(true, "basketball");
  pointer("down", 1, 80, 200);
  pointer("move", 1, 80, 135);
  pointer("down", 2, 550, 185, button("Throw"));
  input.update(1 / 60);
  expect(input.pressed("chargeThrow")).toBe(true);
  expect(node.textContent).not.toMatch(/cancel/i);
  pointer("move", 2, 0, 0);
  pointer("up", 2, 0, 0);
  input.update(1 / 60);
  expect(input.getFrame().lookYaw).toBeGreaterThan(0);
  expect(input.justReleased("chargeThrow")).toBe(true);
  expect(input.pressed("sprint")).toBe(true);
});

it("returns the stick to its corner, fades after 10 s and keeps the trigger independent", async () => {
  const { stick, button, pointer, input } = await setup({});
  vi.advanceTimersByTime(9999);
  expect(stick.dataset.faded).toBeUndefined();
  pointer("down", 1, 80, 200);
  pointer("move", 1, 80, 135);
  pointer("down", 2, 550, 185, button("Fire"));
  input.update(1 / 60);
  expect(input.pressed("fire")).toBe(true);
  expect(input.pressed("sprint")).toBe(true);
  expect(stick.dataset.sprinting).toBe("true");
  pointer("up", 1, 80, 135);
  expect(stick.style.left).toBe("");
  input.update(1 / 60);
  expect(input.justPressed("jump")).toBe(false);
  expect(input.pressed("fire")).toBe(true);
  pointer("up", 2, 550, 185);
  input.update(1 / 60);
  expect(input.pressed("fire")).toBe(false);
  await act(async () => vi.advanceTimersByTime(9999));
  expect(stick.dataset.faded).toBeUndefined();
  vi.advanceTimersByTime(1);
  expect(stick.dataset.faded).toBe("true");
  pointer("down", 3, 80, 200);
  expect(stick.dataset.faded).toBeUndefined();
  pointer("up", 3, 80, 200);
  input.update(1 / 60);
  expect(input.justPressed("jump")).toBe(true);
  pointer("down", 4, 210, 60);
  pointer("up", 4, 210, 60);
  input.update(1 / 60);
  expect(input.justPressed("jump")).toBe(false);
});

it("frees the action thumb for fire after a tap on Aim, keeps a drag momentary and clears cancelled input", async () => {
  const { button, pointer, input, stick } = await setup({
    requestPermission: vi.fn(),
  });
  const aim = button("Aim");
  pointer("down", 1, 80, 200);
  pointer("move", 1, 80, 150);
  pointer("down", 2, 540, 120, aim);
  pointer("up", 2, 540, 120);
  pointer("down", 3, 540, 190, button("Fire"));
  input.update(1 / 60);
  expect(aim.getAttribute("aria-pressed")).toBe("true");
  expect(input.getFrame().buttons).toMatchObject({
    fire: true,
    aim: true,
    sprint: true,
  });
  pointer("up", 3, 540, 190);
  pointer("down", 4, 540, 120, aim);
  pointer("up", 4, 540, 120);
  input.update(1 / 60);
  expect(input.justReleased("aim")).toBe(true);
  pointer("down", 5, 540, 120, aim);
  pointer("move", 5, 550, 135);
  pointer("up", 5, 550, 135);
  input.update(1 / 60);
  expect(input.pressed("aim")).toBe(false);
  expect(input.getFrame().lookYaw).toBeLessThan(0);
  pointer("down", 6, 540, 190, button("Fire"));
  input.update(1 / 60);
  pointer("cancel", 6, 540, 190);
  input.update(1 / 60);
  expect(input.pressed("sprint")).toBe(false);
  expect(input.justReleased("fire")).toBe(false);
  expect(stick.dataset.moving).toBeUndefined();
});
