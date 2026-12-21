// @vitest-environment happy-dom
import { StrictMode } from "react";
import { createRoot, flushGlobalEffects, useFrame } from "@react-three/fiber";
import type { WebGLRenderer } from "three";
import { expect, it, vi } from "vitest";
import { metrics } from "@/gameplay/metrics";
import { PHYSICS_PRIORITY } from "@/engine/physics/frameOrder";
import { Diagnostics, type TimingCapture } from "./Diagnostics";

vi.mock("@/engine/networking/GameSyncProvider", () => {
  const getPlayers = () => new Map();
  return { useGameSync: () => ({ getPlayers }) };
});

it("matches animation timestamps to game frames and freezes only completed play on exit", async () => {
  const canvas = document.createElement("canvas");
  const panel = document.createElement("output");
  panel.id = "diagnostics";
  document.body.append(panel);
  const root = createRoot(canvas);
  const info = {
    autoReset: true,
    reset: vi.fn(),
    render: { calls: 42 },
    memory: { textures: 2, geometries: 5 },
  };
  let now = 0;
  await root.configure({
    frameloop: "never",
    size: { width: 800, height: 600, top: 0, left: 0 },
    gl: {
      info,
      domElement: canvas,
      render: () => {
        now += 2;
      },
      setSize: vi.fn(),
      setPixelRatio: vi.fn(),
      forceContextLoss: vi.fn(),
      xr: new EventTarget(),
    } as unknown as WebGLRenderer,
  });
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const saved = vi.fn<(capture: TimingCapture) => void>();
  function Step() {
    useFrame(({ camera }) => {
      now += 1;
      camera.position.x += 0.03;
    }, PHYSICS_PRIORITY);
    return null;
  }
  function play(sceneHeight = 640) {
    return root
      .render(
        <StrictMode>
          <Diagnostics sceneHeight={sceneHeight} onCapture={saved} />
          <Step />
        </StrictMode>,
      )
      .getState();
  }
  try {
    const { advance, camera } = play();
    await vi.waitFor(() => expect(metrics.enabled).toBe(true));
    metrics.trace!.bodyStep(
      camera.position,
      camera.position.clone().setX(0.05),
    );
    expect(info.autoReset).toBe(false);
    function render(i: number) {
      now = i * 10;
      // Manual Fiber advance takes seconds. Its live after-effect receives ms.
      advance(now / 1000, false);
      flushGlobalEffects("after", i * 9);
      flushGlobalEffects("after", i * 9 + 2);
    }
    for (let i = 0; i <= 50; i++) render(i);
    let index = 50;
    play(480);
    await vi.waitFor(() => {
      render(++index);
      expect(metrics.trace?.frames().at(-1)?.sceneHeight).toBe(480);
    });
    for (let i = index + 1; i <= 100; i++) render(i);
    expect(panel.textContent).toContain("100.0 FPS");
    expect(panel.textContent).toContain("Camera frozen between ticks · 0/100");
    expect(panel.textContent).toContain("42 draws");
    expect(panel.textContent).toContain("Mouse · unlocked");
    expect(saved).not.toHaveBeenCalled();
    root.render(<></>);
    await vi.waitFor(() => expect(metrics.enabled).toBe(false));
    expect(info.autoReset).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
    const first = saved.mock.calls[0][0];
    expect(first.sceneHeight).toBe(480);
    expect(first.frames[0].sceneHeight).toBe(640);
    expect(first.summary).toMatchObject({
      frames: 100,
      betweenTickFrames: 100,
      frozenBetweenTicks: 0,
      frameMs: { p95: expect.closeTo(10) },
      rafMs: { p95: 9 },
      submitMs: { p95: 3 },
      physicsMs: { p95: 1 },
      targetGapCm: { p95: expect.closeTo(3) },
    });
    play();
    await vi.waitFor(() => expect(metrics.enabled).toBe(true));
    render(5000);
    render(5001);
    root.render(<></>);
    await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    expect(first.frames.length).toBe(100);
    expect(saved.mock.calls[1][0].summary).toMatchObject({
      frames: 1,
      frameMs: { max: expect.closeTo(10) },
    });
  } finally {
    clock.mockRestore();
    root.unmount();
    panel.remove();
  }
});
