// @vitest-environment happy-dom
import { StrictMode, act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { audioManager } from "@/engine/audio/AudioManager";
import { YjsWebRtcAdapter } from "@/engine/networking/YjsWebRtcAdapter";
import { GameMenu } from "@/ui/menu/GameMenu";
import type { GameProps } from "./Game";
import App from "./App";

// Keep the actual session, room and settings UI. No GPU, peers or hardware.
vi.mock("./Game", () => ({
  Game({ sceneReady, onSceneReady }: GameProps) {
    useEffect(onSceneReady, [onSceneReady]);
    return <GameMenu open={sceneReady} onOpenChange={() => {}} />;
  },
}));

const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
const stop = vi.fn();
const track = { stop, addEventListener: vi.fn() };
const stream = {
  getAudioTracks: () => [track],
  getTracks: () => [track],
} as unknown as MediaStream;
let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  getUserMedia.mockResolvedValue(stream);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia,
      enumerateDevices: async () => [
        { kind: "audioinput", deviceId: "usb", label: "USB mic" },
        { kind: "audiooutput", deviceId: "headphones", label: "Headphones" },
      ],
    },
  });
  vi.spyOn(audioManager, "init").mockResolvedValue();
  vi.spyOn(audioManager, "outgoingStream").mockImplementation(() =>
    audioManager.microphoneState() === "on" ? stream : undefined,
  );
  vi.spyOn(YjsWebRtcAdapter.prototype, "connect").mockResolvedValue();
  vi.spyOn(YjsWebRtcAdapter.prototype, "setLocalStream");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  await audioManager.setInputDevice("default");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  getUserMedia.mockReset();
  stop.mockReset();
});

const render = () =>
  act(async () =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
const mic = () =>
  document.querySelector<HTMLElement>(
    '[role="switch"][aria-label="Microphone"]',
  )!;
const click = (el: HTMLElement) => act(async () => el.click());
async function join() {
  await click(
    Array.from(container.querySelectorAll("button")).find(
      (el) => el.textContent === "Join lobby",
    )!,
  );
  await act(async () => vi.dynamicImportSettled());
  expect(mic()).not.toBeNull();
}

it("keeps capture off through device selection and joining, then shares a late opt-in", async () => {
  localStorage.setItem("friendslop_micMuted", "true");
  await render();
  expect(container.querySelector("button")?.textContent).toBe("Join lobby");
  expect(mic().getAttribute("aria-checked")).toBe("false");
  const speakers = container.querySelector<HTMLElement>(
    '[role="switch"][aria-label="Speakers"]',
  )!;
  await click(speakers);
  expect(localStorage.getItem("friendslop_masterMuted")).toBe("true");
  const picker = container.querySelector<HTMLElement>(
    '[aria-label="Microphone device"]',
  )!;
  await act(async () => {
    picker.focus();
    picker.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  });
  await click(
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (el) => el.textContent === "USB mic",
    )!,
  );
  expect(localStorage.getItem("friendslop_micDevice")).toBe("usb");
  expect(audioManager.init).not.toHaveBeenCalled();
  await join();
  expect(audioManager.isMasterMuted()).toBe(true);
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(YjsWebRtcAdapter.prototype.setLocalStream).not.toHaveBeenCalled();
  await click(mic());
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
    audio: expect.objectContaining({ deviceId: { ideal: "usb" } }),
  });
  expect(YjsWebRtcAdapter.prototype.setLocalStream).toHaveBeenCalledWith(
    stream,
  );
  await click(mic());
  expect(stop).toHaveBeenCalledOnce();
  expect(localStorage.getItem("friendslop_micMuted")).toBe("true");
});

it("opens a remembered mic once on the splash and reuses it after joining", async () => {
  localStorage.setItem("friendslop_micMuted", "false");
  localStorage.setItem("friendslop_micDevice", "usb");
  await render();
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
    audio: expect.objectContaining({ deviceId: { ideal: "usb" } }),
  });
  expect(mic().getAttribute("aria-checked")).toBe("true");
  expect(YjsWebRtcAdapter.prototype.setLocalStream).not.toHaveBeenCalled();
  await join();
  expect(getUserMedia).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  expect(YjsWebRtcAdapter.prototype.setLocalStream).toHaveBeenCalledWith(
    stream,
  );
});

it("discards permission granted after switching off, even after joining", async () => {
  let allow!: (stream: MediaStream) => void;
  getUserMedia.mockReturnValueOnce(
    new Promise((resolve) => {
      allow = resolve;
    }),
  );
  await render();
  expect(getUserMedia).not.toHaveBeenCalled();
  await click(mic());
  expect(getUserMedia).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Waiting for microphone");
  await click(mic());
  await join();
  await act(async () => allow(stream));
  expect(stop).toHaveBeenCalledOnce();
  expect(YjsWebRtcAdapter.prototype.setLocalStream).not.toHaveBeenCalled();
  expect(getUserMedia).toHaveBeenCalledOnce();
});

it("allows joining after denial and retries only on an explicit opt-in", async () => {
  getUserMedia.mockRejectedValueOnce(
    new DOMException("Denied", "NotAllowedError"),
  );
  await render();
  await click(mic());
  expect(container.textContent).toContain("Microphone unavailable");
  expect(localStorage.getItem("friendslop_micMuted")).toBe("true");
  await join();
  expect(getUserMedia).toHaveBeenCalledOnce();
  await click(mic());
  expect(getUserMedia).toHaveBeenCalledTimes(2);
  expect(mic().getAttribute("aria-checked")).toBe("true");
});
