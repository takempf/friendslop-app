// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

class Worker extends EventTarget {
  scriptURL = new URL("./sw.js", location.href).href;
  state = "installing";
  postMessage = vi.fn();
}
class Registration extends EventTarget {
  waiting?: Worker;
  installing?: Worker;
  update = vi.fn(async () => undefined);
  download() {
    const worker = (this.installing = new Worker());
    this.dispatchEvent(new Event("updatefound"));
    return () => {
      this.waiting = worker;
      worker.state = "installed";
      worker.dispatchEvent(new Event("statechange"));
      return worker;
    };
  }
}
class Container extends EventTarget {
  controller: Worker | null = null;
  register = vi.fn(async () => registration);
}
let registration: Registration, container: Container, playing: boolean;
let installed: boolean;
const reload = vi.fn();
const settle = () => new Promise((done) => setTimeout(done));
const tab = () => import("./updates");

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("PROD", true);
  reload.mockReset();
  registration = new Registration();
  container = new Container();
  playing = installed = false;
  vi.stubGlobal("navigator", {
    serviceWorker: container,
    locks: {
      request: async (
        _: string,
        options: { ifAvailable?: boolean },
        run: (lock: object | null) => unknown,
      ) => {
        if (options.ifAvailable) return run(playing ? null : {});
        playing = true;
        return run({});
      },
    },
  });
  vi.spyOn(window, "matchMedia").mockImplementation(
    () => ({ matches: installed }) as MediaQueryList,
  );
  vi.spyOn(window.location, "reload").mockImplementation(reload);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("downloads nothing for a visitor who only sees the lobby", async () => {
  (await tab()).enterLobby();
  expect(container.register).not.toHaveBeenCalled();
});

it("saves the game once an app opens or a game loads", async () => {
  installed = true;
  const updates = await tab();
  updates.enterLobby();
  updates.saveOffline();
  expect(container.register).toHaveBeenCalledOnce();
});

it("does not reload when the first copy finishes", async () => {
  (await tab()).saveOffline();
  await settle();
  registration.download()();
  container.controller = new Worker();
  container.dispatchEvent(new Event("controllerchange"));
  expect(reload).not.toHaveBeenCalled();
});

it("installs a release from the lobby and reloads into it", async () => {
  container.controller = new Worker();
  (await tab()).enterLobby();
  await settle();
  const next = registration.download()();
  await settle();
  expect(next.postMessage).toHaveBeenCalledWith("activate");
  container.controller = next;
  container.dispatchEvent(new Event("controllerchange"));
  expect(reload).toHaveBeenCalledOnce();
});

it("catches a release that was already downloading", async () => {
  container.controller = new Worker();
  const finish = registration.download();
  (await tab()).enterLobby();
  await settle();
  const next = finish();
  await settle();
  expect(next.postMessage).toHaveBeenCalledOnce();
});

it("never interrupts a game, then updates in the next lobby", async () => {
  container.controller = new Worker();
  const updates = await tab();
  updates.enterLobby();
  updates.startPlaying();
  await settle();
  const next = registration.download()();
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(next.postMessage).not.toHaveBeenCalled();
  expect(registration.update).not.toHaveBeenCalled();
  container.dispatchEvent(new Event("controllerchange"));
  expect(reload).not.toHaveBeenCalled();
  playing = false;
  vi.resetModules();
  (await tab()).enterLobby();
  await settle();
  expect(next.postMessage).toHaveBeenCalledOnce();
});

it("waits for a game in another tab and checks again on return", async () => {
  container.controller = new Worker();
  playing = true;
  (await tab()).enterLobby();
  await settle();
  const next = registration.download()();
  await settle();
  expect(next.postMessage).not.toHaveBeenCalled();
  playing = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(next.postMessage).toHaveBeenCalledOnce();
  expect(registration.update).toHaveBeenCalled();
});

it("keeps the game playable when saving fails", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  container.register.mockRejectedValue(new Error("blocked"));
  (await tab()).saveOffline();
  await settle();
  expect(warn).toHaveBeenCalledOnce();
});

it("holds the exclusive lock through activation, including a competing join", async () => {
  let exclusive = false;
  let grant!: () => void;
  vi.spyOn(navigator.locks, "request").mockImplementation(
    async (_name, options, run) => {
      if (options.mode === "shared") {
        if (exclusive)
          await new Promise<void>((done) => {
            grant = done;
          });
        return run!({} as Lock);
      }
      if (exclusive) return run!(null);
      exclusive = true;
      try {
        return await run!({} as Lock);
      } finally {
        exclusive = false;
        grant?.();
      }
    },
  );
  container.controller = new Worker();
  const lobby = await tab();
  lobby.enterLobby();
  await settle();
  const next = registration.download()();
  await settle();
  expect(exclusive).toBe(true);
  vi.resetModules();
  const other = await tab();
  other.enterLobby();
  await settle();
  const loaded = vi.fn();
  void Promise.resolve(other.startPlaying()).then(loaded);
  await settle();
  expect(loaded).not.toHaveBeenCalled();
  container.controller = next;
  container.dispatchEvent(new Event("controllerchange"));
  next.state = "activated";
  next.dispatchEvent(new Event("statechange"));
  await settle();
  expect(exclusive).toBe(false);
  expect(loaded).toHaveBeenCalledWith(false);
});

it("does not force replacement without Web Locks", async () => {
  vi.stubGlobal("navigator", { serviceWorker: container });
  container.controller = new Worker();
  const updates = await tab();
  updates.enterLobby();
  await settle();
  const next = registration.download()();
  await settle();
  expect(next.postMessage).not.toHaveBeenCalled();
});

it("recognizes iOS standalone without a matching media query", async () => {
  vi.stubGlobal("navigator", { serviceWorker: container, standalone: true });
  (await tab()).enterLobby();
  expect(container.register).toHaveBeenCalledOnce();
});

it("ignores a different project's controller and leaves dev outside the update protocol", async () => {
  container.controller = Object.assign(new Worker(), {
    scriptURL: new URL("/other/sw.js", location.href).href,
  });
  const updates = await tab();
  expect(updates.savedOffline()).toBe(false);
  vi.stubEnv("PROD", false);
  const lock = vi.spyOn(navigator.locks, "request");
  updates.enterLobby();
  updates.startPlaying();
  expect(lock).not.toHaveBeenCalled();
  expect(container.register).not.toHaveBeenCalled();
});

it("retries a blocked registration on play and requests only one reload", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  registration.waiting = undefined;
  container.controller = new Worker();
  container.register.mockRejectedValueOnce(new Error("blocked"));
  const updates = await tab();
  updates.enterLobby();
  await settle();
  updates.saveOffline();
  await settle();
  expect(container.register).toHaveBeenCalledTimes(2);
  container.controller = new Worker();
  container.dispatchEvent(new Event("controllerchange"));
  container.dispatchEvent(new Event("controllerchange"));
  expect(reload).toHaveBeenCalledOnce();
});

it("catches an update that takes control while registration is pending", async () => {
  container.controller = new Worker();
  const next = new Worker();
  container.register.mockImplementationOnce(async () => {
    container.controller = next;
    container.dispatchEvent(new Event("controllerchange"));
    return registration;
  });
  (await tab()).enterLobby();
  await settle();
  expect(reload).toHaveBeenCalledOnce();
});

it("does not enter play on the old page if registration stalls during replacement", async () => {
  container.controller = new Worker();
  container.register.mockImplementationOnce(() => new Promise(() => {}));
  const updates = await tab();
  updates.enterLobby();
  container.controller = new Worker();
  container.dispatchEvent(new Event("controllerchange"));
  expect(await updates.startPlaying()).toBe(false);
  expect(reload).toHaveBeenCalledOnce();
});

it("checks the actual controller at join even if controllerchange is queued behind the play lock", async () => {
  container.controller = new Worker();
  const updates = await tab();
  updates.enterLobby();
  await settle();
  container.controller = new Worker();
  expect(await updates.startPlaying()).toBe(false);
  container.dispatchEvent(new Event("controllerchange"));
  expect(reload).toHaveBeenCalledOnce();
});

it("lets a join through if the browser never finishes switching releases", async () => {
  container.controller = new Worker();
  let release: Promise<unknown> | undefined;
  vi.spyOn(navigator.locks, "request").mockImplementation(
    async (_: string, options: unknown, run?: unknown) => {
      const grant = run as (lock: object) => Promise<unknown>;
      if ((options as { ifAvailable?: boolean }).ifAvailable)
        return (release = Promise.resolve(grant({})));
      await release;
      return grant({});
    },
  );
  const updates = await tab();
  updates.enterLobby();
  await settle();
  vi.useFakeTimers();
  try {
    registration.download()();
    const join = updates.startPlaying();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await join).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
