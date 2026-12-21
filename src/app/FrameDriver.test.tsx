// @vitest-environment happy-dom
import { useFrame } from "@react-three/fiber";
import { useBeforePhysicsStep } from "@react-three/rapier";
import { expect, it, onTestFinished, vi } from "vitest";
import { INPUT_PRIORITY, PHYSICS_STEP } from "@/engine/physics/frameOrder";
import {
  InputTimeline,
  type InputCommand,
} from "@/gameplay/player/InputTimeline";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { createEmptyFrame } from "@/engine/input/actions";
import { inputManager } from "@/engine/input/useInput";
import { EquipmentProvider } from "@/gameplay/equipment/EquipmentContext";
import { InputTicker } from "./Game";
import { FrameDriver } from "./FrameDriver";
import { gameConfig } from "@/config";

function animationFrames() {
  let tick: FrameRequestCallback = () => {
    throw Error("Unscheduled frame");
  };
  const request = vi
    .spyOn(window, "requestAnimationFrame")
    .mockImplementation((callback) => {
      tick = callback;
      return 1;
    });
  onTestFinished(() => request.mockRestore());
  return (rafMs: number, now = rafMs) => {
    const time = vi.spyOn(performance, "now").mockReturnValue(now);
    try {
      tick(rafMs);
    } finally {
      time.mockRestore();
    }
  };
}

it("advances the live Fiber clock in seconds, limits menu work and only adapts in play", async () => {
  const mount = await createPhysicsScene();
  const tick = animationFrames();
  const height = vi.fn();
  const { frameLimit } = gameConfig;
  const driver = (playing: boolean) => (
    <FrameDriver
      playing={playing}
      menuOpen={!playing}
      minimum={360}
      maximum={1080}
      initialHeight={1080}
      onHeight={height}
    />
  );
  try {
    const { clock, gl } = await mount(driver(false));
    for (let n = 0; n <= 120; n++) tick(100 + (n * 1000) / 60);
    expect(clock.elapsedTime).toBeCloseTo(2);
    expect(gl.render).toHaveBeenCalledTimes(31);
    expect(height).not.toHaveBeenCalled();
    gameConfig.frameLimit = 60;
    await mount(driver(true));
    for (let n = 0; n <= 80; n++) tick(2200 + n * 25);
    expect(clock.elapsedTime).toBeCloseTo(4.1);
    expect(height).toHaveBeenCalledTimes(1);
    expect(height.mock.calls[0][0]).toBeLessThan(1080);
    expect(gameConfig.sceneHeight).toBe(1080);
  } finally {
    gameConfig.frameLimit = frameLimit;
  }
});

it("caps only the menu at 15 FPS and resumes the latest play limit on the next refresh", async () => {
  const mount = await createPhysicsScene();
  const tick = animationFrames();
  const height = vi.fn();
  const { frameLimit, reduceBackground } = gameConfig;
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  onTestFinished(() => {
    hidden.mockRestore();
    Object.assign(gameConfig, { frameLimit, reduceBackground });
  });
  let refresh = 0;
  async function second(mode: "playing" | "menu" | "chat", fps: number) {
    const { gl } = await mount(
      <FrameDriver
        playing={mode === "playing"}
        menuOpen={mode === "menu"}
        minimum={360}
        maximum={1080}
        initialHeight={1080}
        onHeight={height}
      />,
    );
    vi.mocked(gl.render).mockClear();
    tick((refresh++ * 1000) / 120);
    expect(gl.render).toHaveBeenCalledOnce();
    for (let i = 1; i < 120; i++) tick((refresh++ * 1000) / 120);
    expect(gl.render).toHaveBeenCalledTimes(fps);
  }

  gameConfig.reduceBackground = false;
  gameConfig.frameLimit = 0;
  await second("menu", 15);
  await second("playing", 120);
  await second("menu", 15);
  gameConfig.frameLimit = 60;
  await second("menu", 15);
  expect(gameConfig.frameLimit).toBe(60);
  await second("playing", 60);
  await second("chat", 60);
  gameConfig.reduceBackground = true;
  await second("chat", 30);
  await second("menu", 15);
  hidden.mockReturnValue(true);
  await second("menu", 5);
  hidden.mockReturnValue(false);
  await second("menu", 15);
  await second("playing", 60);
});

it("handles a tap between menu frames and does not reopen on a held Start", async () => {
  const mount = await createPhysicsScene();
  const tick = animationFrames();
  const button = vi.fn();
  const menu = vi.fn();
  const buttons = Array.from({ length: 16 }, () => ({
    value: 0,
    pressed: false,
    touched: false,
  }));
  const pad = {
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons,
  };
  const device = inputManager.getActiveDevice();
  vi.stubGlobal("navigator", { getGamepads: () => [pad] });
  onTestFinished(() => {
    vi.unstubAllGlobals();
    inputManager.reset();
    inputManager.setActiveDevice(device);
  });
  const controls = (open: boolean) => (
    <EquipmentProvider>
      <InputTicker
        readLockMode={() => "unlocked"}
        menuOpen={open}
        onButton={button}
        onMenu={menu}
        onHeld={vi.fn()}
      />
    </EquipmentProvider>
  );
  inputManager.setGameplayActive(false);
  const { gl } = await mount(controls(true));
  buttons[13].pressed = true;
  tick(16);
  buttons[13].pressed = false;
  tick(32);
  buttons[9].pressed = true;
  tick(48);
  expect(gl.render).not.toHaveBeenCalled();
  expect(button.mock.calls).toEqual([[13], [9]]);
  inputManager.setGameplayActive(true);
  const { advance } = await mount(controls(false));
  advance(0.05, false);
  expect(inputManager.justPressed("menu")).toBe(true);
  expect(menu).not.toHaveBeenCalled();
  expect(button).toHaveBeenCalledTimes(2);
  buttons[9].pressed = false;
  advance(0.06, false);
  buttons[9].pressed = true;
  advance(0.07, false);
  expect(button).toHaveBeenCalledTimes(3);
  expect(button).toHaveBeenLastCalledWith(9);
});

it("keeps movement and captured aim current across menu, resolution and visibility changes", async () => {
  const mount = await createPhysicsScene();
  const tick = animationFrames();
  const timeline = new InputTimeline<number>();
  const frame = createEmptyFrame();
  const commands: InputCommand<number>[] = [];
  function Controls() {
    useFrame((_, delta) => {
      timeline.sample(performance.now(), frame, [], delta);
      timeline.setViewYaw(frame.lookYaw);
      timeline.setViewContext(frame.lookYaw);
    }, INPUT_PRIORITY);
    useBeforePhysicsStep(() => commands.push(timeline.consume()));
    return null;
  }
  const height = vi.fn();
  const scene = (playing: boolean, maximum: number) => (
    <>
      <FrameDriver
        playing={playing}
        menuOpen={!playing}
        minimum={360}
        maximum={maximum}
        initialHeight={maximum}
        onHeight={height}
      />
      <Controls />
    </>
  );
  await mount(scene(true, 1080));
  tick(1000);
  tick(1020);
  timeline.cancel();
  await mount(scene(false, 1080));
  tick(1050);
  await mount(scene(false, 720));
  tick(1100);
  await mount(scene(false, 480));
  tick(1140);
  timeline.cancel();
  await mount(scene(true, 480));
  tick(1170);
  frame.moveY = 1;
  frame.lookYaw = 0.35;
  tick(1190);
  tick(1210);
  function check(now: number) {
    const latest = commands.at(-1)!;
    expect(now - latest.deadlineMs).toBeGreaterThanOrEqual(0);
    expect(now - latest.deadlineMs).toBeLessThan(PHYSICS_STEP * 1000);
    expect(latest.frame.moveY).toBe(frame.moveY);
    expect(latest.viewYaw).toBe(frame.lookYaw);
    expect(latest.view).toBe(frame.lookYaw);
  }
  check(1210);
  // A busy renderer can deliver a callback well after the display timestamp.
  frame.moveY = -1;
  frame.lookYaw = -0.2;
  tick(1230, 1300);
  tick(1250, 1320);
  check(1320);
  document.dispatchEvent(new Event("visibilitychange"));
  tick(5310);
  frame.moveY = 0;
  frame.lookYaw = 0.1;
  tick(5330);
  tick(5350);
  check(5350);
});
