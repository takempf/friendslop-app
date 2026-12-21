// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { audioManager } from "./audio/AudioManager";
import type { GameProps } from "./components/Game/Game";
import GameSession from "./components/Game/GameSession";
import App from "./App";

vi.mock("./audio/AudioManager", () => ({
  audioManager: {
    init: vi.fn(),
    setMasterVolume: vi.fn(),
    setMasterMuted: vi.fn(),
    setMicMuted: vi.fn(),
    setInputDevice: vi.fn(async () => {}),
    setOutputDevice: vi.fn(async () => {}),
  },
}));
vi.mock("./components/Game/GameSession", () => ({
  default: vi.fn(({ sceneReady }: GameProps) =>
    sceneReady ? <div>Connected</div> : <canvas />,
  ),
}));

vi.mock("./benchmark/Benchmark", () => ({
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
    await act(async () => root.render(<App />));
    expect(load).toHaveBeenCalledWith(
      expect.stringContaining('"Geist Variable"'),
    );
    expect(container.textContent).toBe("Loading benchmark…");
    await act(async () => ready());
    expect(container.textContent).toBe("Offline benchmark");
    expect(audioManager.init).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(document, "fonts");
    history.replaceState(null, "", previous);
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("allows retry after an audio failure and keeps loading until the first game frame", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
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
    expect(audioManager.init).not.toHaveBeenCalled();
    const join = () => container.querySelector("button")!.click();
    await act(async () => join());
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "try again",
    );
    await act(async () => join());
    const loading = container.querySelector('[role="progressbar"]');
    expect(loading?.textContent).toContain("Loading Summit");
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
    const { onSceneReady } = vi.mocked(GameSession).mock.calls.at(-1)![0];
    await act(async () => onSceneReady());
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.textContent).toBe("Connected");
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
    container.remove();
    vi.unstubAllGlobals();
  }
});
