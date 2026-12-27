// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

class Worker extends EventTarget {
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
