// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { Startup } from "./startup";

function response(name: string, bytes: number, cached = false) {
  return {
    name: new URL("/friendslop-app/assets/" + name, location.href).href,
    startTime: performance.now(),
    encodedBodySize: bytes,
    transferSize: cached ? 0 : bytes + 300,
  };
}

it("counts completed modules once, skips cached bytes and advances with parallel models", () => {
  const join = new Startup({
    "vendor-three-a.js": 200,
    "GameCanvas-b.js": 400,
    "Raven-c.glb": 300,
    "Dummy-d.glb": 100,
    "moon-e.webp": 50,
    "range-f.wav": 500,
  });
  join.advance("engine");
  expect(join.snapshot()).toMatchObject({
    total: 1050,
    activity: expect.stringContaining("terrain"),
  });
  join.resource({ ...response("vendor-three-a.js", 123), startTime: -1 });
  join.resource(response("unrelated.js", 300));
  join.resource(response("GameCanvas-b.js", 400, true));
  expect(join.snapshot()).toMatchObject({
    loaded: 0,
    cached: 1,
    total: 650,
    activity: expect.stringContaining("renderer"),
  });
  join.resource(response("vendor-three-a.js", 190));
  join.resource(response("vendor-three-a.js", 190, true));
  const raven = join.model("/friendslop-app/assets/Raven-c.glb");
  const dummy = join.model("/friendslop-app/assets/Dummy-d.glb");
  raven(new ProgressEvent("progress", { loaded: 100 }));
  dummy(new ProgressEvent("progress", { loaded: 50 }));
  expect(join.snapshot()).toMatchObject({
    total: 640,
    loaded: 340,
    activity: "Loading models · Raven + 1",
  });
  const partial = join.snapshot().percent;
  join.resource(response("Raven-c.glb", 300));
  raven(new ProgressEvent("progress", { loaded: 300 }));
  expect(join.snapshot().percent).toBeGreaterThan(partial);
  expect(join.snapshot()).toMatchObject({
    loaded: 540,
    activity: "Loading models · Dummy",
  });
  join.resource(response("Dummy-d.glb", 100));
  join.advance("renderer");
  join.advance("physics");
  join.resource(response("moon-e.webp", 50));
  expect(join.snapshot()).toMatchObject({
    loaded: 640,
    total: 640,
    activity: "Building Summit",
  });
  join.advance("frame");
  join.advance("physics");
  join.audio("loading", 350);
  expect(join.snapshot()).toMatchObject({
    activity: "Rendering first frame",
    loaded: 640,
    bank: { loaded: 350, size: 500 },
  });
});

it("counts files from the service worker as saved, even without a size", () => {
  const join = new Startup({
    "vendor-three-a.js": 200,
    "GameCanvas-b.js": 400,
  });
  join.advance("engine");
  const saved = { ...response("vendor-three-a.js", 0), workerStart: 5 };
  join.resource(saved);
  expect(join.snapshot()).toMatchObject({ cached: 1, loaded: 0, total: 400 });
  join.resource({ ...saved, name: response("GameCanvas-b.js", 0).name });
  expect(join.snapshot()).toMatchObject({
    cached: 2,
    activity: "Starting game engine",
  });
});

it("handles unknown lengths without a build manifest or resource timings", () => {
  const join = new Startup({});
  join.advance("engine");
  join.resource(response("Raven.glb?import&url", 70));
  join.audio("loading", 1000);
  const report = join.model("/src/assets/models/weapons/Raven.glb?url");
  report(new ProgressEvent("progress", { loaded: 600 }));
  expect(join.snapshot()).toMatchObject({
    loaded: 600,
    total: 0,
    bank: { loaded: 1000, size: 0 },
  });
  const before = join.snapshot().percent;
  report(new ProgressEvent("progress", { loaded: 700, total: 1000 }));
  expect(join.snapshot().percent).toBeGreaterThan(before);
  join.audio("fallback");
  expect(join.snapshot().sound).toBe("fallback");
});

it("coalesces progress and detaches observers and pending callbacks on exit", () => {
  const disconnect = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      static supportedEntryTypes = ["resource"];
      observe = observe;
      disconnect = disconnect;
    },
  );
  vi.useFakeTimers();
  try {
    const join = new Startup({});
    const update = vi.fn();
    const stop = join.subscribe(update);
    expect(observe).toHaveBeenCalledWith({ type: "resource", buffered: true });
    join.audio("loading", 44);
    join.audio("loading", 142);
    vi.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(1);
    join.audio("ready", 300);
    stop();
    vi.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("counts real transfers when the worker had to fetch an evicted asset", () => {
  const join = new Startup({ "GameCanvas-b.js": 400 });
  join.resource({ ...response("GameCanvas-b.js", 377), workerStart: 5 });
  expect(join.snapshot()).toMatchObject({ cached: 0, loaded: 377 });
});
