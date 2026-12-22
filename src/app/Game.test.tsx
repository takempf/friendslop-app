// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Game } from "./Game";

vi.mock("./GameCanvas", () => ({ GameCanvas: () => null }));
vi.mock("./GameScene", () => ({ GameScene: () => null }));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: {
    microphoneState: () => "off",
    subscribeMicrophone: () => () => {},
    enumerateDevices: async () => [],
    getVolumes: () => ({ mic: 0 }),
  },
}));

it("shows control hints only while the pause menu is open", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const hints = () => container.querySelector('aside[aria-label="Controls"]');
  async function press(key: string) {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    });
  }
  async function play() {
    const button = Array.from(document.querySelectorAll("button")).find(
      (el) => el.textContent === "Play",
    );
    if (!button) throw Error("Missing Play button");
    await act(async () => button.click());
  }
  try {
    await act(async () =>
      root.render(<Game sceneReady onSceneReady={vi.fn()} />),
    );
    expect(hints()?.textContent).toContain("Move");
    await play();
    expect(hints()).toBeNull();

    await press("Escape");
    expect(hints()?.textContent).toContain("Move");
    await play();
    expect(hints()).toBeNull();
    await press("Enter");
    expect(hints()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
