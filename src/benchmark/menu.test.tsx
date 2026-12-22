// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PerspectiveCamera } from "three";
import { expect, it, vi } from "vitest";
import { GraphicsTab } from "@/ui/menu/tabs/GraphicsTab";
import Benchmark from "./Benchmark";
import { Replay } from "./replay";
import { route, scenes, warmupFrames } from "./route";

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

vi.mock("@/app/GameCanvas", () => ({
  GameCanvas: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./BenchmarkScene", () => ({ BenchmarkScene: () => null }));
vi.mock("@/games/firingRange/RangeHUD", () => ({ RangeHUD: () => null }));
vi.mock("@/ui/hud/Reticle", () => ({ Reticle: () => null }));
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
  const rendered = Array.from(route()).length;
  const warmup = warmupFrames * scenes.length;
  const frames = rendered - warmup;
  const queries = Math.ceil(frames / 8);
  const runTasks = async (limit = rendered) => {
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
    const diagnostics = Array.from(menu.querySelectorAll("button")).find(
      (button) => button.textContent === "Performance & diagnostics",
    );
    await act(async () => diagnostics!.click());
    const link = menu.querySelector("a")!;
    expect(link.textContent).toBe("Run benchmark");
    expect(link.target).toBe("_blank");
    expect(link.search).toBe("?benchmark=menu");
    const current = menu.querySelectorAll("a")[1];
    expect(current.textContent).toBe("Test current settings");
    expect(current.search).toContain(
      `&scene=${Math.min(window.innerHeight, 1080)}&output=${window.innerHeight}`,
    );
    expect(summary()).toBeUndefined();

    const verify = vi.spyOn(Replay.prototype, "verify").mockReturnValue({
      missed: true,
      madeTwo: true,
      madeThree: true,
      targets: 6,
      load: true,
      flotation: true,
      boxRounds: 30,
      plankRounds: 30,
      crates: 6,
      panels: 15,
      planks: 11,
      supports: 4,
      peakFragments: 135,
      impact: true,
      articulation: true,
      dummies: 5,
      barrels: 9,
      detonations: 3,
      edgeFracture: true,
      materials: {},
      environment: new Replay().environment.checks,
    });
    history.replaceState(null, "", link.href);
    vi.spyOn(performance, "now").mockImplementation(() => time);
    await act(async () => benchmark.render(<Benchmark />));
    // Fake 16 ms display intervals through the warmup and all gameplay.
    await act(async () => void vi.advanceTimersByTime(rendered * 16));
    expect(readPixels).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(16));
    expect(page.textContent).toContain("Uncapped · warmup");
    expect(
      page.querySelector('[aria-label="Performance by scene"]'),
    ).toBeNull();
    expect(summary()).toBeUndefined();
    await runTasks();
    expect(verify).toHaveBeenCalledTimes(2);
    expect(verify.mock.instances[0]).not.toBe(verify.mock.instances[1]);
    expect(page.textContent).toContain(
      "a miss, a two-pointer and a three-pointer",
    );
    expect(page.textContent).toContain("6 range targets");
    expect(page.textContent).toContain(
      "30 rounds into 6 crates, 30 into the wall",
    );
    expect(page.textContent?.match(/135 moving fragments/g)).toHaveLength(2);
    expect(page.textContent).toContain("5 dummies, 9 barrels");
    expect(page.textContent).toContain("3 barrel detonations");
    expect(page.textContent).toContain(
      "7 shots each on concrete, glass, obsidian and wood",
    );
    for (const material of ["Concrete", "Glass", "Obsidian", "Wood"])
      expect(page.textContent).toContain(material + " impacts");
    // Count 2 ms per submission, intervening 1 ms tasks, and a GPU drain per scene.
    const elapsed = frames * 3 - 1 + 12 * scenes.length;
    const fps = ((frames * 1000) / elapsed).toFixed(1);
    const comparison = page.querySelector(
      '[aria-label="Performance by scene"]',
    )!;
    expect(comparison.querySelectorAll("tbody tr")).toHaveLength(scenes.length);
    expect(comparison.querySelector("td")?.textContent).toBe("16.00");
    expect(comparison.querySelectorAll(".behind")).toHaveLength(scenes.length);
    expect(comparison.querySelectorAll(".ahead")).toHaveLength(scenes.length);
    expect(page.textContent).toContain(
      `${scenes.length} of ${scenes.length} scenes averaged at least 120 FPS uncapped`,
    );
    expect(page.textContent).toContain(
      "2.00 ms or less for 95% of uncapped frames",
    );
    const plot = page.querySelector('[role="img"]')!;
    expect(plot.getAttribute("aria-label")).toContain(
      "Peak 16.00 ms in Atrium",
    );
    expect(plot.querySelectorAll("svg")).toHaveLength(scenes.length);
    const select = async (name: string, value: string) => {
      const control = page.querySelector<HTMLSelectElement>(
        `select[aria-label="${name}"]`,
      )!;
      await act(async () => {
        control.value = value;
        control.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    await select("Zoom to scene", String(scenes.indexOf("timber")));
    expect(plot.querySelectorAll("svg")).toHaveLength(1);
    expect(plot.getAttribute("aria-label")).toContain(
      "Peak 16.00 ms in Wood destruction",
    );
    await select("Timing metric", "submit");
    expect(plot.getAttribute("aria-label")).toContain(
      "CPU submit time in milliseconds by scene. Peak 2.00 ms in Wood destruction",
    );
    expect(readPixels).toHaveBeenCalledTimes(2 * scenes.length);
    expect(deleteSync.mock.calls.length).toBe(fenceSync.mock.calls.length);
    expect(close).toHaveBeenCalledTimes(2);
    const table = page.querySelector('[aria-label="Uncapped rendering"]');
    expect(table?.textContent).toContain("Pachinko");
    expect(table?.textContent).toContain("Explosive barrels");
    expect(table?.textContent).toContain("Clear to storm");
    expect(table?.textContent).toContain("Room lights");
    expect(table?.textContent).toContain("Sunset and sunrise");
    expect(table?.textContent).toContain("Target practice");
    expect(table?.textContent).toContain(fps);
    expect(table?.textContent).toContain(`${(elapsed / 1000).toFixed(3)} s`);
    expect(page.textContent).toContain("Separate GPU timing is unavailable");
    expect(page.textContent).toContain("Save JSON");
    expect(page.textContent).toContain("Close this tab");
    await act(async () => {
      window.dispatchEvent(new Event("storage"));
    });
    expect(summary()).toContain("62.5 FPS");
    expect(summary()).toContain(
      `Uncapped · ${fps} FPS · ${(elapsed / frames).toFixed(2)} ms average`,
    );
    expect(summary()).toContain("p99 16.00 ms");
    expect(summary()).toContain(`${frames} of ${frames} frames over 12.5 ms`);
    const previousRun = summary();

    extension.mockReturnValue({ TIME_ELAPSED_EXT: 2, GPU_DISJOINT_EXT: 3 });
    getParameter.mockReturnValue(false);
    getQueryParameter.mockImplementation((_, key) => (key === 1 ? true : 3e6));
    await act(async () => benchmark.render(<Benchmark key="retry" />));
    await act(async () => void vi.advanceTimersByTime((rendered + 1) * 16));
    await runTasks(warmup + 3);
    expect(page.textContent).toContain("Uncapped · Atrium");
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("storage"));
    });
    await runTasks();
    expect(page.querySelector('[role="alert"]')).toBeTruthy();
    expect(
      page.querySelector('[aria-label="Performance by scene"]'),
    ).toBeNull();
    expect(summary()).toBe(previousRun);
    expect(deleteSync.mock.calls.length).toBe(fenceSync.mock.calls.length);
    expect(close).toHaveBeenCalledTimes(4);
    expect(deleteQuery).toHaveBeenCalledTimes(queries);

    // Skip unavailable GPU timers and keep the throughput clock independent.
    getQueryParameter.mockReturnValueOnce(false);
    beginQuery.mockClear();
    endQuery.mockClear();
    await act(async () => benchmark.render(<Benchmark key="with-timer" />));
    await act(async () => void vi.advanceTimersByTime((rendered + 1) * 16));
    await runTasks();
    expect(beginQuery).toHaveBeenCalledTimes(queries);
    expect(endQuery).toHaveBeenCalledTimes(queries);
    expect(deleteQuery).toHaveBeenCalledTimes(queries * 2);
    expect(page.textContent).toContain("GPU p95");
    expect(page.textContent).toContain("3.00 ms");
    expect(page.textContent).toContain(fps);

    // Never replace the last verified result with a run that skipped work.
    verify.mockImplementationOnce(() => {
      throw Error("Incomplete gameplay in benchmark. Check madeThree.");
    });
    await act(async () => benchmark.render(<Benchmark key="incomplete" />));
    await act(async () => void vi.advanceTimersByTime((rendered + 1) * 16));
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      "Check madeThree",
    );
    expect(page.textContent).not.toContain("Save JSON");
    expect(tasks).toHaveLength(0);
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
