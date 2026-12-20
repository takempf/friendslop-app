// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audioManager } from "@/audio/AudioManager";
import { navigate } from "@/input/navigation";
import { gameConfig, updateConfig } from "@/config";
import { hint, resetPreferences } from "@/input/preferences";
import { GameMenu } from "./GameMenu";
import { PerspectiveCamera } from "three";
import { FrameTrace, summarizeTiming } from "@/gameplay/frameTrace";

vi.mock("@/audio/AudioManager", () => ({
  audioManager: {
    enumerateDevices: async () => [],
    getVolumes: () => ({ mic: 0 }),
    getPeerVolumes: () => ({}),
    setMasterMuted: vi.fn(),
    setMicMuted: vi.fn(),
    setPeerMuted: vi.fn(),
    setMasterVolume: vi.fn(),
  },
}));

vi.mock("@/sync/GameSyncProvider", () => ({
  useGameSync: () => ({
    myName: "Local",
    myColorIndex: 0,
    myEmojiIndex: 0,
    connectedPeers: [{ id: 7, name: "Guest", colorIndex: 1, emojiIndex: 1 }],
    audioBlocked: false,
  }),
}));

function control(selector: string) {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing menu control ${selector}`);
  return element;
}

async function clickTab(name: string) {
  const tab = Array.from(
    document.querySelectorAll<HTMLElement>('[role="tab"]'),
  ).find((el) => el.textContent === name);
  if (!tab) throw new Error(`Missing tab ${name}`);
  await act(async () => {
    tab.click();
  });
  expect(tab.getAttribute("aria-selected")).toBe("true");
}

describe("Game menu", () => {
  let root: Root;
  let container: HTMLDivElement;
  const onOpenChange = vi.fn();

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <StrictMode>
          <GameMenu open onOpenChange={onOpenChange} />
        </StrictMode>,
      );
    });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("enables live measurements and downloads the paused capture locally", async () => {
    await clickTab("Graphics");
    const toggle = control('[aria-label="Performance summary"]');
    const initial = gameConfig.diagnostics;
    const download = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const blob = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:timing");
    try {
      await act(async () => toggle.click());
      expect(gameConfig.diagnostics).toBe(true);
      expect(document.body.textContent).toContain("1,800 frames");
      expect(document.body.textContent).not.toContain("Save timing JSON");
      const trace = new FrameTrace();
      const camera = new PerspectiveCamera();
      trace.bodyStep(camera.position, camera.position.clone().setX(0.08));
      trace.finish(0, 0, 0, camera);
      trace.frame.frameMs = 10;
      trace.finish(10, 10, 12, camera);
      const frames = trace.frames();
      const capture = {
        browser: "Firefox/163.0",
        recordedAt: "2026-12-19T12:00:00.000Z",
        width: 1280,
        height: 720,
        sceneHeight: 640,
        settings: {
          mouseSensitivity: 1,
          autoAimMouse: false,
          crt: true,
          dither: true,
          ambientOcclusion: true,
          clouds: true,
          shadowSize: 2048,
          showFps: false,
          showPerf: false,
        },
        frames,
        summary: summarizeTiming(frames),
      };
      await act(async () =>
        root.render(
          <StrictMode>
            <GameMenu open capture={capture} onOpenChange={onOpenChange} />
          </StrictMode>,
        ),
      );
      expect(document.body.textContent).toContain("p99 10.00 ms");
      expect(document.body.textContent).toContain(
        "Camera frozen between ticks · 1 of 1",
      );
      const save = [...document.querySelectorAll("button")].find(
        (button) => button.textContent === "Save timing JSON",
      );
      await act(async () => save!.click());
      expect(download.mock.instances[0]).toMatchObject({
        download: "summit-timing-Firefox-163.0.json",
      });
      expect(JSON.parse(await (blob.mock.calls[0][0] as Blob).text())).toEqual(
        JSON.parse(JSON.stringify(capture)),
      );
    } finally {
      download.mockRestore();
      blob.mockRestore();
      await act(async () => updateConfig("diagnostics", initial));
    }
  });

  it("persists ambient occlusion independently of the retro filters", async () => {
    await clickTab("Graphics");
    const { ambientOcclusion, crtEnabled, ditherEnabled } = gameConfig;
    try {
      expect(document.body.textContent).toContain("Ambient occlusion (AO)");
      const toggle = control(
        '[role="switch"][aria-label="Ambient occlusion (AO)"]',
      );
      await act(async () => toggle.click());
      expect(toggle.getAttribute("aria-checked")).toBe(
        String(!ambientOcclusion),
      );
      expect(localStorage.getItem("friendslop_graphics_ambientOcclusion")).toBe(
        String(!ambientOcclusion),
      );
      expect(gameConfig).toMatchObject({
        crtEnabled,
        ditherEnabled,
        ambientOcclusion: !ambientOcclusion,
      });
    } finally {
      await act(async () => updateConfig("ambientOcclusion", ambientOcclusion));
    }
  });

  it("saves Native and updates the graphics readout after resize and density changes", async () => {
    const saved = gameConfig.sceneHeight;
    vi.stubGlobal("innerWidth", 1440);
    vi.stubGlobal("innerHeight", 900);
    vi.stubGlobal("devicePixelRatio", 2);
    const density = window.matchMedia("(resolution: 2dppx)");
    const matchMedia = window.matchMedia.bind(window);
    vi.stubGlobal("matchMedia", (query: string) =>
      query === "(resolution: 2dppx)" ? density : matchMedia(query),
    );
    try {
      await clickTab("Graphics");
      const slider = control('input[type="range"]');
      await act(async () => {
        slider.focus();
        slider.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "End",
            code: "End",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      expect(localStorage.getItem("friendslop_graphics_sceneHeight")).toBe(
        "native",
      );
      expect(document.body.textContent).toContain("Native · 2880 × 1800");
      await act(async () => {
        vi.stubGlobal("innerHeight", 720);
        window.dispatchEvent(new Event("resize"));
      });
      expect(document.body.textContent).toContain("Native · 2880 × 1440");
      await act(async () => {
        vi.stubGlobal("devicePixelRatio", 1);
        density.dispatchEvent(new Event("change"));
      });
      expect(document.body.textContent).toContain("Native · 1440 × 720");
      await act(async () => {
        slider.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowLeft",
            code: "ArrowLeft",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      expect(gameConfig.sceneHeight).toBe(640);
      expect(document.body.textContent).toContain("CRT Output Resolution");
    } finally {
      await act(async () => updateConfig("sceneHeight", saved));
    }
  });

  it("passes keyboard changes on the master slider to the audio manager", async () => {
    const slider = control('input[type="range"]');
    await act(async () => {
      slider.focus();
      slider.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          code: "ArrowLeft",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(audioManager.setMasterVolume).toHaveBeenCalledExactlyOnceWith(99);
    expect(localStorage.getItem("friendslop_masterVolume")).toBe("99");
  });

  it("dismisses a device list with Escape without closing the game menu", async () => {
    const picker = control('[role="combobox"]');
    await act(async () => {
      picker.focus();
      picker.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          code: "ArrowDown",
          cancelable: true,
          bubbles: true,
        }),
      );
    });
    expect(picker.getAttribute("aria-expanded")).toBe("true");
    await act(async () => {
      control('[role="listbox"]').dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          cancelable: true,
          bubbles: true,
        }),
      );
    });
    expect(picker.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("sends controller Back to the open device list first", async () => {
    const picker = control('[role="combobox"]');
    await act(async () => {
      picker.focus();
      picker.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(picker.getAttribute("aria-expanded")).toBe("true");
    await act(async () => navigate(1, onOpenChange));
    expect(picker.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).not.toHaveBeenCalled();
  });
  it("applies each mute once and reflects it in the switch and stored preferences", async () => {
    const output = control('[role="switch"][aria-label="Sound output"]');
    expect(output.getAttribute("aria-checked")).toBe("true");
    await act(async () => {
      const label = output.parentElement?.querySelector("label");
      expect(label?.textContent).toContain("Sound output");
      label?.click();
    });
    expect(output.getAttribute("aria-checked")).toBe("false");
    expect(audioManager.setMasterMuted).toHaveBeenCalledExactlyOnceWith(true);
    expect(localStorage.getItem("friendslop_masterMuted")).toBe("true");
    expect(control('input[type="range"]').hasAttribute("disabled")).toBe(true);
    await act(async () => {
      control('[role="switch"][aria-label="Microphone"]').click();
    });
    expect(audioManager.setMicMuted).toHaveBeenCalledExactlyOnceWith(true);
    expect(localStorage.getItem("friendslop_micMuted")).toBe("true");
  });

  it("keeps peer mute separate from master output across tab changes", async () => {
    await clickTab("Players");
    const peer = '[role="switch"][aria-label="Voice audio for Guest"]';
    await act(async () => {
      control(peer).click();
    });
    expect(audioManager.setPeerMuted).toHaveBeenCalledExactlyOnceWith(7, true);
    expect(audioManager.setMasterMuted).not.toHaveBeenCalled();
    await clickTab("Controls");
    expect(control("table").textContent).toContain("WASD");
    await clickTab("Graphics");
    expect(control('[aria-label="CRT mask style"]')).toBeTruthy();
    await clickTab("Players");
    expect(control(peer).getAttribute("aria-checked")).toBe("false");
  });

  it("captures a key, rejects conflicts and updates the same binding shown in play", async () => {
    await clickTab("Controls");
    await act(async () =>
      control('[aria-label="Change Jump keyboard"]').click(),
    );
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { code: "KeyE", key: "e" }),
      );
    });
    expect(document.body.textContent).toContain("Already assigned");
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { code: "KeyJ", key: "j" }),
      );
    });
    expect(hint("jump", "keyboard")).toBe("J");
    expect(control('[aria-label="Change Jump keyboard"]').textContent).toBe(
      "J",
    );
    await act(async () =>
      control('[aria-label="Change Fire gamepad"]').click(),
    );
    await act(async () => navigate(4, onOpenChange));
    expect(hint("fire", "gamepad")).toBe("LB");
    expect(hint("chargeThrow", "gamepad")).toBe("LB");
    await act(async () => resetPreferences());
  });
  it("changes a setting with controller confirmation", async () => {
    const output = control('[role="switch"][aria-label="Sound output"]');
    output.focus();
    await act(async () => navigate(0, onOpenChange));
    expect(audioManager.setMasterMuted).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("moves controller focus and confirms Play once", async () => {
    const play = Array.from(document.querySelectorAll("button")).find(
      (el) => el.textContent === "Play",
    )!;
    play.focus();
    await act(async () => navigate(13, onOpenChange));
    expect(document.activeElement).not.toBe(play);
    await act(async () => navigate(12, onOpenChange));
    expect(document.activeElement).toBe(play);
    await act(async () => navigate(0, onOpenChange));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
  it("defaults mouse auto aim off and persists independent input preferences", async () => {
    await clickTab("Controls");
    for (const [device, key, initial] of [
      ["Mouse & keyboard", "autoAimMouse", false],
      ["Gamepad", "autoAimGamepad", true],
      ["Touch", "autoAimTouch", true],
    ] as const) {
      const toggle = control(
        `[role="switch"][aria-label="Auto aim for ${device}"]`,
      );
      expect(toggle.getAttribute("aria-checked")).toBe(String(initial));
      await act(async () => toggle.click());
      expect(gameConfig[key]).toBe(!initial);
      expect(localStorage.getItem(`friendslop_controls_${key}`)).toBe(
        String(!initial),
      );
      await act(async () => toggle.click());
    }
  });

  it("persists reduced camera motion from the Controls tab", async () => {
    await clickTab("Controls");
    const toggle = control(
      '[role="switch"][aria-label="Reduce camera motion"]',
    );
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("friendslop_controls_reduceCameraMotion")).toBe(
      "true",
    );
    await act(async () => toggle.click());
  });

  it("keeps the panel mounted through its exit and cancels a stale close on reopen", async () => {
    const dialog = control('[role="dialog"]');
    const render = (open: boolean) =>
      act(async () => {
        root.render(
          <StrictMode>
            <GameMenu open={open} onOpenChange={onOpenChange} />
          </StrictMode>,
        );
      });
    // happy-dom has no CSS animation timeline. Let the real dialog observe
    // a pending transition, then signal completion after reopening.
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const getAnimations = vi.fn(() => [{ finished }]);
    Object.assign(dialog, { getAnimations });
    const nextFrame = () =>
      act(async () => {
        await new Promise(requestAnimationFrame);
      });
    await render(false);
    await nextFrame();
    expect(getAnimations).toHaveBeenCalled();
    expect(control('[role="dialog"][data-ending-style]')).toBe(dialog);
    await render(true);
    await act(async () => finish());
    await nextFrame();
    expect(control('[role="dialog"][data-open]')).toBe(dialog);
    expect(dialog.hasAttribute("data-ending-style")).toBe(false);
    await render(false);
    await nextFrame();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("resumes via Play and leaves the menu open on Escape", async () => {
    const dialog = control('[role="dialog"]');
    await act(async () => {
      dialog.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    const play = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Play",
    );
    await act(async () => {
      play?.click();
    });
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
