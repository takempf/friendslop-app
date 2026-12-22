// @vitest-environment happy-dom
import { act, StrictMode, Suspense, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushGlobalEffects, type RootState } from "@react-three/fiber";
import type { WebGLRenderer } from "three";
import { expect, it, vi } from "vitest";
import { GameMenu } from "@/ui/menu/GameMenu";
import { beginStartup, endStartup } from "@/engine/startup";
import { GameCanvas } from "./GameCanvas";

vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: {
    microphoneState: () => "off",
    subscribeMicrophone: () => () => {},
    enumerateDevices: async () => [],
    getVolumes: () => ({ mic: 0 }),
  },
}));

it("keeps a single renderer through scene suspension and Play, then disposes it on exit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const progress = beginStartup({});
  const bounds = vi
    .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 0, 800, 600));

  // Exercise the actual Fiber renderer lifecycle without a GPU or a browser.
  const forceContextLoss = vi.fn();
  const render = vi.fn();
  const revealed = vi.fn();
  let advance!: RootState["advance"];
  let skylineDepth = Infinity;
  const createRenderer = vi.fn(
    ({ canvas }: { canvas: unknown }) =>
      ({
        domElement: canvas,
        render,
        setSize: vi.fn(),
        setPixelRatio: vi.fn(),
        xr: new EventTarget(),
        forceContextLoss,
      }) as unknown as WebGLRenderer,
  );
  let loaded = false;
  let finishLoading!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishLoading = () => {
      loaded = true;
      resolve();
    };
  });
  let second = false;
  let resolveSecond!: () => void;
  const another = new Promise<void>((resolve) => {
    resolveSecond = () => {
      second = true;
      resolve();
    };
  });
  function Scene({ playing }: { playing: boolean }) {
    if (!loaded) throw pending;
    if (playing && !second) throw another;
    return null;
  }
  function Session() {
    const [ready, setReady] = useState(false);
    const [open, setOpen] = useState(true);
    const [chat, setChat] = useState(false);
    const [diagnostics, setDiagnostics] = useState(false);
    const onReady = useCallback(() => {
      revealed();
      setReady(true);
    }, []);
    return (
      <>
        <GameCanvas
          frameloop="never"
          gl={createRenderer}
          onCreated={(state) => {
            advance = state.advance;
            const { camera } = state;
            // Check the actual Fiber projection. Its default far plane differs
            // from a standalone Three camera and clips the distant peaks.
            skylineDepth = camera.position
              .clone()
              .set(0, 0, -2000)
              .applyMatrix4(camera.projectionMatrix).z;
          }}
          onSceneReady={ready ? undefined : onReady}
        >
          <Scene playing={!open} />
          {diagnostics && <group />}
        </GameCanvas>
        <GameMenu open={ready && open} onOpenChange={setOpen} />
        {!open && (
          <>
            <span>Playing</span>
            <button onClick={() => setOpen(true)}>Open settings</button>
            <button onClick={() => setChat(!chat)}>
              {chat ? "Close chat" : "Chat"}
            </button>
            <button onClick={() => setDiagnostics(!diagnostics)}>
              Toggle stats
            </button>
          </>
        )}
      </>
    );
  }
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <Suspense fallback="Lobby">
            <Session />
          </Suspense>
        </StrictMode>,
      ),
    );
    const canvas = container.querySelector("canvas");
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(createRenderer).toHaveBeenCalledTimes(1);
    expect(progress.snapshot().activity).toContain("Initializing physics");
    expect(skylineDepth).toBeLessThan(1);
    expect(container.textContent).not.toContain("Lobby");
    await act(async () => advance(0));
    expect(revealed).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {
      finishLoading();
      await pending;
    });
    // Neither mounting the scene nor another canvas finishing is sufficient.
    expect(progress.snapshot().activity).toBe("Rendering first frame");
    await act(async () => flushGlobalEffects("after", 1));
    expect(revealed).not.toHaveBeenCalled();
    render.mockClear();
    await act(async () => advance(2));
    expect(render).toHaveBeenCalledBefore(revealed);
    const play = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Play",
    );
    expect(play?.disabled).toBe(false);
    await act(async () => {
      play?.click();
    });
    expect(container.textContent).toContain("Playing");
    await act(async () => {
      resolveSecond();
      await another;
    });
    const click = async (label: string) =>
      act(async () => {
        const button = Array.from(document.querySelectorAll("button")).find(
          (el) => el.textContent === label,
        );
        expect(button).toBeTruthy();
        button!.click();
      });
    for (let cycle = 0; cycle < 2; cycle++) {
      await click("Chat");
      await click("Close chat");
      await click("Toggle stats");
      await click("Open settings");
      await click("Play");
      expect(container.querySelector("canvas")).toBe(canvas);
    }
    expect(createRenderer).toHaveBeenCalledOnce();
    await act(async () => advance(3));
    expect(revealed).toHaveBeenCalledOnce();
    // Fiber releases the WebGL context 500 ms after its unmount callback.
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(container.querySelector("canvas")).toBe(canvas);
    expect(forceContextLoss).not.toHaveBeenCalled();
  } finally {
    endStartup();
    await act(async () => root.unmount());
    await vi.advanceTimersByTimeAsync(1000);
    bounds.mockRestore();
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
  expect(forceContextLoss).toHaveBeenCalledOnce();
});
