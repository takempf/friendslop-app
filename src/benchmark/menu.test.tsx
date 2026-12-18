// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PerspectiveCamera } from "three";
import { expect, it, vi } from "vitest";
import { GraphicsTab } from "@/components/GameMenu/tabs/GraphicsTab";
import Benchmark from "./Benchmark";

let time = 0;
const readPixels = vi.fn(() => {
  time += 12;
});
const fenceSync = vi.fn(() => ({}));
const deleteSync = vi.fn();
const extension = vi.fn();
const deleteQuery = vi.fn();
const getQueryParameter = vi.fn();
const getParameter = vi.fn();
const beginQuery = vi.fn();
const endQuery = vi.fn();

vi.mock("@/components/Game/GameCanvas", () => ({
  GameCanvas: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/Game/GameScene", () => ({ GameScene: () => null }));
vi.mock("@/games/firingRange/RangeHUD", () => ({ RangeHUD: () => null }));
vi.mock("@/components/HUD/Reticle/Reticle", () => ({ Reticle: () => null }));
vi.mock("@react-three/fiber", () => ({
  useThree: () => () => ({
    camera: new PerspectiveCamera(),
    clock: { elapsedTime: 0 },
    gl: {
      getContext: () => ({
        fenceSync,
        deleteSync,
        clientWaitSync: () => 1,
        getExtension: extension,
        createQuery: () => ({}),
        beginQuery,
        endQuery,
        getQueryParameter,
        getParameter,
        deleteQuery,
        QUERY_RESULT_AVAILABLE: 1,
        readPixels,
        flush: vi.fn(),
        isContextLost: () => false,
        getError: () => 0,
        NO_ERROR: 0,
      }),
      domElement: document.createElement("canvas"),
      info: { render: { calls: 1, triangles: 1 }, reset: vi.fn() },
    },
    advance: () => {
      time += 2;
    },
  }),
}));

it("links to the display benchmark and updates Graphics only after a complete run", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
  });
  // Drive the task queue independently of the simulated 62.5 Hz display.
  const tasks: Array<() => void> = [];
  const close = vi.fn();
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = { onmessage: () => {}, close };
      port2 = {
        postMessage: () =>
          tasks.push(() => {
            time += 1;
            this.port1.onmessage();
          }),
        close,
      };
    },
  );
  const runTasks = async (limit = 2000) => {
    await act(async () => {
      for (let i = 0; i < limit && tasks.length; i++) {
        tasks.shift()!();
        await Promise.resolve();
      }
    });
  };
  const previous = window.location.href;
  const menu = document.createElement("div");
  const page = document.createElement("div");
  const settings = createRoot(menu);
  const benchmark = createRoot(page);
  const summary = () =>
    menu.querySelector('[aria-label="Last benchmark"]')?.textContent;
  try {
    await act(async () => settings.render(<GraphicsTab />));
    const link = menu.querySelector("a")!;
    expect(link.textContent).toBe("Run benchmark");
    expect(link.target).toBe("_blank");
    expect(link.search).toBe("?benchmark=menu");
    expect(summary()).toBeUndefined();

    history.replaceState(null, "", link.href);
    vi.spyOn(performance, "now").mockImplementation(() => time);
    await act(async () => benchmark.render(<Benchmark />));
    // Fake 16 ms display intervals through the warmup and all four views.
    await act(async () => vi.advanceTimersByTimeAsync(1056 * 16));
    expect(readPixels).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(16));
    expect(page.textContent).toContain("Uncapped · warmup");
    expect(summary()).toBeUndefined();
    await runTasks();
    // No further animation callbacks. Count 960 submissions, the 959
    // intervening tasks, and one 12 ms GPU wait per measured view.
    expect(readPixels).toHaveBeenCalledTimes(8);
    expect(deleteSync.mock.calls.length).toBe(fenceSync.mock.calls.length);
    expect(close).toHaveBeenCalledTimes(2);
    const table = page.querySelector('[aria-label="Uncapped rendering"]');
    expect(table?.textContent).toContain("328.0");
    expect(table?.textContent).toContain("2.927 s");
    expect(page.textContent).toContain("Separate GPU timing is unavailable");
    expect(page.textContent).toContain("Save JSON");
    expect(page.textContent).toContain("Close this tab");
    await act(async () => {
      window.dispatchEvent(new Event("storage"));
    });
    expect(summary()).toContain("62.5 FPS");
    expect(summary()).toContain("Uncapped · 328.0 FPS · 3.05 ms average");
    expect(summary()).toContain("p99 16.00 ms");
    expect(summary()).toContain("960 of 960 frames over 12.5 ms");
    const previousRun = summary();

    extension.mockReturnValue({ TIME_ELAPSED_EXT: 2, GPU_DISJOINT_EXT: 3 });
    getParameter.mockReturnValue(false);
    getQueryParameter.mockImplementation((_, key) => (key === 1 ? true : 3e6));
    await act(async () => benchmark.render(<Benchmark key="retry" />));
    await act(async () => vi.advanceTimersByTimeAsync(18000));
    await runTasks(99);
    expect(page.textContent).toContain("Uncapped · atrium");
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("storage"));
    });
    await runTasks();
    expect(page.querySelector('[role="alert"]')).toBeTruthy();
    expect(summary()).toBe(previousRun);
    expect(deleteSync.mock.calls.length).toBe(fenceSync.mock.calls.length);
    expect(close).toHaveBeenCalledTimes(4);
    expect(deleteQuery).toHaveBeenCalledTimes(120);

    // Skip unavailable GPU timers and keep the throughput clock independent.
    getQueryParameter.mockReturnValueOnce(false);
    beginQuery.mockClear();
    endQuery.mockClear();
    await act(async () => benchmark.render(<Benchmark key="with-timer" />));
    await act(async () => vi.advanceTimersByTimeAsync(20000));
    await runTasks();
    expect(beginQuery).toHaveBeenCalledTimes(120);
    expect(endQuery).toHaveBeenCalledTimes(120);
    expect(deleteQuery).toHaveBeenCalledTimes(240);
    expect(page.textContent).toContain("GPU p95");
    expect(page.textContent).toContain("3.00 ms");
    expect(page.textContent).toContain("328.0");
  } finally {
    await act(async () => {
      benchmark.unmount();
      settings.unmount();
    });
    history.replaceState(null, "", previous);
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
