// @vitest-environment happy-dom
import { createRoot } from "@react-three/fiber";
import { getPerf, PerfHeadless } from "r3f-perf";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import type { WebGLRenderer } from "three";
import { expect, it, vi } from "vitest";

it("starts chart sampling after lazy loading and toggling the overlay in Strict Mode", async () => {
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    size: { width: 320, height: 100, top: 0, left: 0 },
    gl: {
      domElement: canvas,
      getContext: () => ({ getExtension: () => null, getParameter: () => 0 }),
      info: {
        reset: vi.fn(),
        render: { calls: 1, triangles: 2, points: 0, lines: 0 },
      },
      render: vi.fn(),
      setSize: vi.fn(),
      setPixelRatio: vi.fn(),
      forceContextLoss: vi.fn(),
      xr: new EventTarget(),
    } as unknown as WebGLRenderer,
  });

  // Resolve after the fallback commits so the profiler mounts inside an
  // existing StrictMode tree, as it does with a saved overlay preference.
  let finishLoading!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishLoading = resolve;
  });
  const Overlay = lazy(async () => {
    await pending;
    return { default: PerfHeadless };
  });
  let phase = "";
  function Marker({ name }: { name: string }) {
    useEffect(() => {
      phase = name;
    }, [name]);
    return null;
  }
  function render(show: boolean) {
    return root.render(
      <StrictMode>
        {show ? (
          <Suspense fallback={<Marker name="loading" />}>
            <Overlay />
            <Marker name="active" />
          </Suspense>
        ) : (
          <Marker name="off" />
        )}
      </StrictMode>,
    );
  }

  vi.useFakeTimers({
    toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"],
  });
  try {
    const store = render(true);
    await vi.waitFor(() => expect(phase).toBe("loading"));
    finishLoading();
    for (let mount = 0; mount < 2; mount++) {
      if (mount) {
        render(false);
        await vi.waitFor(() => expect(phase).toBe("off"));
        render(true);
      }
      await vi.waitFor(() => expect(phase).toBe("active"));
      const { log, chart } = getPerf();
      // Drive the actual Fiber effects past the 20-frame refresh-rate probe.
      for (let i = 0; i < 90; i++) {
        vi.advanceTimersByTime(8);
        store.getState().advance(performance.now() / 1000, true);
      }
      expect(getPerf().log).not.toBe(log);
      expect(getPerf().chart).not.toBe(chart);
      expect(getPerf().chart.data.fps.some((fps) => fps > 0)).toBe(true);
    }
  } finally {
    root.unmount();
    vi.useRealTimers();
  }
});
