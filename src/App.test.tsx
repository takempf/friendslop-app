// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { audioManager } from "./audio/AudioManager";
import App from "./App";

vi.mock("./audio/AudioManager", () => ({
  audioManager: {
    init: vi.fn(),
    setMasterVolume: vi.fn(),
    setMasterMuted: vi.fn(),
    setMicMuted: vi.fn(),
  },
}));
vi.mock("./components/Game/GameSession", () => ({
  default: () => <div>Connected</div>,
}));

vi.mock("./benchmark/Benchmark", () => ({
  default: () => <div>Offline benchmark</div>,
}));

it("starts the benchmark without joining the lobby or initializing audio", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const previous = window.location.href;
  try {
    history.replaceState(null, "", "?benchmark");
    await act(async () => root.render(<App />));
    expect(container.textContent).toBe("Offline benchmark");
    expect(audioManager.init).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, "", previous);
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps the join button available after an audio failure and restores saved preferences on retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    localStorage.setItem("friendslop_masterVolume", "44");
    localStorage.setItem("friendslop_micMuted", "true");
    vi.mocked(audioManager.init)
      .mockRejectedValueOnce(new Error("Audio unavailable"))
      .mockResolvedValueOnce(undefined);
    await act(async () => root.render(<App />));
    expect(audioManager.init).not.toHaveBeenCalled();
    const join = container.querySelector("button")!;
    await act(async () => {
      join.click();
    });
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "try again",
    );
    await act(async () => {
      join.click();
    });
    expect(audioManager.init).toHaveBeenCalledTimes(2);
    expect(audioManager.setMasterVolume).toHaveBeenCalledExactlyOnceWith(44);
    expect(audioManager.setMicMuted).toHaveBeenCalledExactlyOnceWith(true);
    expect(container.textContent).toBe("Connected");
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
    container.remove();
    vi.unstubAllGlobals();
  }
});
