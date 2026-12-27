// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { audioManager } from "@/engine/audio/AudioManager";
import { startup } from "@/engine/startup";
import type { GameProps } from "./Game";
import GameSession from "./GameSession";
import App from "./App";
import * as updates from "@/engine/updates";

vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: {
    init: vi.fn(),
    enumerateDevices: async () => [],
    microphoneState: () => "off",
    subscribeMicrophone: () => () => {},
    stopLocalStream: vi.fn(),
    setMasterVolume: vi.fn(),
    setMasterMuted: vi.fn(),
    setMicMuted: vi.fn(),
    setInputDevice: vi.fn(async () => {}),
    setOutputDevice: vi.fn(async () => {}),
  },
}));
vi.mock("./GameSession", () => ({
  default: vi.fn(({ sceneReady }: GameProps) =>
    sceneReady ? <div>Connected</div> : <canvas />,
  ),
}));

vi.mock("@/benchmark/Benchmark", () => ({
  default: () => <div>Offline benchmark</div>,
}));

it("loads Geist before the benchmark draws signs without joining the lobby or starting audio", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const previous = window.location.href;
  let ready!: () => void;
  const loaded = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const load = vi.fn(() => loaded);
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { load },
  });
  try {
    history.replaceState(null, "", "?benchmark");
    const lobby = vi.spyOn(updates, "enterLobby");
    const playing = vi.spyOn(updates, "startPlaying");
    await act(async () => root.render(<App />));
    expect(load).toHaveBeenCalledWith(
      expect.stringContaining('"Geist Variable"'),
    );
    expect(container.textContent).toBe("Loading benchmark…");
    await act(async () => ready());
    expect(container.textContent).toBe("Offline benchmark");
    expect(lobby).not.toHaveBeenCalled();
    expect(playing).toHaveBeenCalledOnce();
    expect(audioManager.init).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(document, "fonts");
    vi.restoreAllMocks();
    history.replaceState(null, "", previous);
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("allows retry after an audio failure and keeps loading until the first game frame", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const sizes = document.createElement("script");
  sizes.id = "startup-sizes";
  sizes.type = "application/json";
  sizes.textContent = JSON.stringify({
    "GameSession-a.js": 500000,
    "Raven-b.glb": 700000,
    "range-c.wav": 3200000,
  });
  document.head.append(sizes);
  const root = createRoot(container);
  try {
    localStorage.setItem("friendslop_masterVolume", "44");
    localStorage.setItem("friendslop_micMuted", "true");
    localStorage.setItem("friendslop_micDevice", "usb-mic");
    localStorage.setItem("friendslop_speakerDevice", "headphones");
    let startAudio!: () => void;
    const pendingAudio = new Promise<void>((resolve) => {
      startAudio = resolve;
    });
    vi.mocked(audioManager.init)
      .mockRejectedValueOnce(new Error("Audio unavailable"))
      .mockReturnValueOnce(pendingAudio);
    await act(async () => root.render(<App />));
    expect(container.textContent).toContain("~4.4 MB on first join");
    expect(audioManager.init).not.toHaveBeenCalled();
    const join = () =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-describedby="join-hint"]',
        )!
        .click();
    await act(async () => join());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "try again",
    );
    await act(async () => join());
    const loading = container.querySelector('[role="progressbar"]');
    expect(loading?.textContent).toContain("Loading Summit");
    expect(loading?.getAttribute("aria-valuenow")).toBe("0");
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Initializing audio",
    );
    expect(container.textContent).toContain("0 B / ~1.2 MB");
    expect(container.querySelector("button")).toBeNull();
    expect(GameSession).not.toHaveBeenCalled();
    await act(async () => startAudio());
    expect(audioManager.init).toHaveBeenCalledTimes(2);
    expect(audioManager.setMasterVolume).toHaveBeenCalledExactlyOnceWith(44);
    expect(audioManager.setMicMuted).toHaveBeenCalledExactlyOnceWith(true);
    expect(audioManager.setInputDevice).toHaveBeenCalledExactlyOnceWith(
      "usb-mic",
    );
    expect(audioManager.setOutputDevice).toHaveBeenCalledExactlyOnceWith(
      "headphones",
    );
    expect(container.querySelector("canvas")).toBeTruthy();
    expect(container.querySelector('[role="progressbar"]')).toBe(loading);
    expect(container.textContent).toContain("Initializing renderer");
    await act(async () => {
      startup!.advance("physics");
      startup!.audio("loading", 600000);
      await new Promise(requestAnimationFrame);
    });
    expect(container.textContent).toContain("Initializing physics");
    expect(container.textContent).toContain("600 kB / 3.2 MB");
    await act(async () => startup!.advance("frame"));
    expect(container.textContent).toContain("Rendering first frame");
    expect(Number(loading?.getAttribute("aria-valuenow"))).toBeLessThan(100);
    const { onSceneReady } = vi.mocked(GameSession).mock.calls.at(-1)![0];
    await act(async () => onSceneReady());
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.textContent).toBe("Connected");
    expect(startup).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
    container.remove();
    sizes.remove();
    vi.unstubAllGlobals();
  }
});

it("unlocks audio on tap but defers loading the game until the play lock is acquired", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("PROD", true);
  let grant!: () => void;
  const request = vi.fn(
    (_name: string, _options: unknown, run: () => Promise<void>) => {
      grant = () => void run();
      return new Promise(() => {});
    },
  );
  vi.stubGlobal("navigator", {
    locks: { request },
    serviceWorker: { controller: null },
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  vi.clearAllMocks();
  try {
    await act(async () => root.render(<App />));
    await act(async () =>
      Array.from(container.querySelectorAll("button"))
        .find((b) => b.textContent?.includes("Join lobby"))!
        .click(),
    );
    expect(audioManager.init).toHaveBeenCalledOnce();
    expect(GameSession).not.toHaveBeenCalled();
    await act(async () => grant());
    expect(GameSession).toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
