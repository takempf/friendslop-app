import { FrameDriver } from "./FrameDriver";
import { NavigationPad, navigate } from "@/engine/input/navigation";
import { listenForInterruptions } from "@/engine/input/interruption";
import { usePreferences, hint, moveHint } from "@/engine/input/preferences";
import type { ActiveDevice } from "@/engine/input/actions";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { TouchControls } from "@/ui/controls/TouchControls";
import { useTiltLook } from "@/ui/controls/useTiltLook";
import { Kbd, Panel } from "tk-design-system";
import { RangeHUD } from "@/games/firingRange/RangeHUD";
import { ChallengeHUD } from "@/games/basketball/challenge/ChallengeHUD";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import {
  lazy,
  Suspense,
  useRef,
  useState,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useCallback,
  type JSX,
} from "react";
import { useFrame } from "@react-three/fiber";
import { Stats } from "@react-three/drei";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { GameMenu } from "@/ui/menu/GameMenu";
import { ChatOverlay } from "@/ui/chat/ChatOverlay";
import { Reticle } from "@/ui/hud/Reticle";
import { interactionPromptElement } from "@/ui/hud/reticleCircleElement";
import hud from "@/ui/hud/StatusPanel.module.css";
import {
  usePointerLock,
  type PointerLockMode,
} from "@/engine/input/usePointerLock";
import { Diagnostics, type TimingCapture } from "./Diagnostics";
import { metrics } from "@/gameplay/metrics";
import { gameConfig } from "@/config";
import { useRenderResolution } from "@/engine/rendering/useRenderResolution";
import { useActiveDevice, inputManager } from "@/engine/input/useInput";

import { GameScene } from "./GameScene";
import { GameCanvas } from "./GameCanvas";
import css from "./Game.module.css";

const Perf = lazy(() =>
  import("r3f-perf").then(({ Perf }) => ({ default: Perf })),
);
type UiMode = "playing" | "chat" | "menu";

const IDLE_CURSOR_TIMEOUT_MS = 3000;

/** Sample once before look and targeting. Rapier consumes movement later. */
export function InputTicker({
  readLockMode,
  menuOpen,
  onMenu,
  onButton,
  onHeld,
}: {
  readLockMode: () => PointerLockMode;
  menuOpen: boolean;
  onMenu: () => void;
  onButton: (button: number) => void;
  onHeld: (held: string | undefined) => void;
}): null {
  const [pad] = useState(() => new NavigationPad());
  const { heldEntityRef, heldPropRef } = useEquipment();
  const previous = useRef<string | undefined>(undefined);
  function pollNavigation(menuPressed = false) {
    const button = gameConfig.gamepadEnabled ? pad.poll() : undefined;
    if (button !== undefined) {
      inputManager.setActiveDevice("gamepad");
      onButton(button);
    } else if (menuPressed && !pad.startHeld) onMenu();
  }

  // A tap can begin and end between two menu renders. Poll only navigation
  // at display cadence, keeping gameplay samples on the simulation clock.
  const pollMenu = useEffectEvent(pollNavigation);
  useLayoutEffect(() => {
    if (!menuOpen) return;
    function tick() {
      request = requestAnimationFrame(tick);
      if (!document.hidden) pollMenu();
    }
    let request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [menuOpen]);

  useFrame((_, delta) => {
    inputManager.update(delta);
    metrics.trace?.sample(
      inputManager.getFrame(),
      readLockMode(),
      performance.now(),
    );
    if (!menuOpen) pollNavigation(inputManager.justPressed("menu"));
    const held = heldPropRef.current
      ? "prop"
      : EQUIPMENT[heldEntityRef.current]?.kind;
    if (previous.current !== held) {
      previous.current = held;
      onHeld(held);
    }
  }, INPUT_PRIORITY);
  return null;
}

/** Bindings for what the hands hold, shown beside the pause menu. */
function ControlHints({
  held,
  device,
}: {
  held: string | undefined;
  device: ActiveDevice;
}): JSX.Element {
  const gun = held === "gun";
  const hints: [string, string][] = [
    [moveHint(device), "Move"],
    [hint("sprint", device), "Sprint"],
    [hint("jump", device), "Jump"],
    [hint("crouch", device), "Crouch"],
    [
      hint("interact", device),
      held === "prop" ? "Drop" : held ? "Use / drop" : "Pick up / use",
    ],
  ];
  if (gun)
    hints.push(
      [hint("fire", device), "Fire"],
      [hint("aim", device), "Aim"],
      [hint("reload", device), "Reload"],
      [hint("secondary", device), "Function"],
    );
  else if (held) {
    if (device === "keyboard") hints.push([hint("fire", device), "Toss"]);
    hints.push(["Hold " + hint("chargeThrow", device), "Charge arc throw"]);
  }
  hints.push([device === "keyboard" ? "Enter" : "View", "Chat"]);
  return (
    <Panel className={css.controls} as="aside" aria-label="Controls">
      {hints.map(([key, label]) => (
        <span key={label}>
          <Kbd>{key}</Kbd>
          {label}
        </span>
      ))}
    </Panel>
  );
}

export interface GameProps {
  sceneReady: boolean;
  onSceneReady: () => void;
}

export function Game({ sceneReady, onSceneReady }: GameProps): JSX.Element {
  const gameContainerRef = useRef<HTMLCanvasElement>(null);
  const [held, setHeld] = useState<string>();
  const [lost, setLost] = useState(false);
  const [generation, restore] = useState(0);
  usePreferences();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const bindCanvas = useCallback((node: HTMLCanvasElement | null) => {
    gameContainerRef.current = node;
    setCanvas(node);
  }, []);
  const { locked, readLockMode, setPointerLockOnElement } = usePointerLock();
  const [mode, setMode] = useState<UiMode>("menu");
  const menuOpen = mode === "menu" && (sceneReady || lost);
  const [capture, setCapture] = useState<TimingCapture>();
  const measuring = gameConfig.diagnostics && mode === "playing";
  const modeRef = useRef<UiMode>(mode);
  const activeDevice = useActiveDevice();
  const touchActive = mode === "playing" && activeDevice === "touch";
  const tilt = useTiltLook(touchActive);
  const [isCursorHidden, setIsCursorHidden] = useState(false);

  const { dpr, minimum, maximum, sceneHeight, outputHeight, onHeight } =
    useRenderResolution();

  const switchMode = useCallback((newMode: UiMode): void => {
    if (newMode !== "playing" && document.pointerLockElement)
      document.exitPointerLock();
    if (newMode === "playing") performance.mark("friendslop-play");
    inputManager.setGameplayActive(newMode === "playing");
    modeRef.current = newMode;
    setMode(newMode);
  }, []);

  useEffect(() => {
    inputManager.setGameplayActive(modeRef.current === "playing");
    return inputManager.connect();
  }, []);

  useEffect(() => {
    const pointer = (e: PointerEvent) => {
      inputManager.setActiveDevice(
        e.pointerType === "touch" ? "touch" : "keyboard",
      );
    };
    document.addEventListener("pointerdown", pointer, true);
    return () => document.removeEventListener("pointerdown", pointer, true);
  }, []);
  useEffect(() => {
    if (!canvas) return;
    return listenForInterruptions(
      canvas,
      () => {
        inputManager.reset();
        switchMode("menu");
      },
      (value) => {
        setLost(value);
        if (!value) restore((n) => n + 1);
      },
    );
  }, [canvas, switchMode]);
  const shouldHideCursor =
    isCursorHidden && mode === "playing" && activeDevice === "gamepad";

  // Hide mouse cursor after 3 seconds of mouse inactivity when gamepad is active in-game
  useEffect(() => {
    if (mode !== "playing" || activeDevice !== "gamepad") {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;

    const startIdleTimer = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setIsCursorHidden(true);
      }, IDLE_CURSOR_TIMEOUT_MS);
    };

    const handleMouseMove = (): void => {
      setIsCursorHidden(false);
      startIdleTimer();
    };

    startIdleTimer();

    window.addEventListener("mousemove", handleMouseMove);
    return (): void => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("mousemove", handleMouseMove);
      setIsCursorHidden(false);
    };
  }, [mode, activeDevice]);

  // Lock reconciliation from external pointerlockchange DOM event
  // Drops to menu only when active device is keyboard/mouse
  useEffect(() => {
    const handlePointerLockChange = (): void => {
      const isLocked = Boolean(document.pointerLockElement);
      if (!isLocked) {
        if (
          modeRef.current === "playing" &&
          inputManager.getActiveDevice() === "keyboard"
        ) {
          switchMode("menu");
        }
      } else {
        if (modeRef.current !== "playing") {
          document.exitPointerLock();
        }
      }
    };

    document.addEventListener("pointerlockchange", handlePointerLockChange);
    return (): void => {
      document.removeEventListener(
        "pointerlockchange",
        handlePointerLockChange,
      );
    };
  }, [switchMode]);

  // Capture-phase keydown for playing mode (Enter -> chat, Escape -> menu)
  useEffect(() => {
    if (mode !== "playing") return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        switchMode("chat");

        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        switchMode("menu");
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return (): void => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [mode, switchMode]);

  const handleMenuAction = (): void => {
    if (!sceneReady || lost) return;
    if (modeRef.current === "playing") {
      switchMode("menu");
    } else if (modeRef.current === "menu") {
      switchMode("playing");
      if (
        inputManager.getActiveDevice() === "keyboard" &&
        gameContainerRef.current
      ) {
        setPointerLockOnElement(gameContainerRef.current);
      }
    }
  };

  const handleContainerClick = (
    event: React.MouseEvent<HTMLDivElement>,
  ): void => {
    // Dialog clicks bubble through React portals. Play already requested the lock.
    if (event.target !== gameContainerRef.current) return;
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (
      modeRef.current === "playing" &&
      !locked &&
      gameContainerRef.current &&
      inputManager.getActiveDevice() === "keyboard"
    ) {
      setPointerLockOnElement(gameContainerRef.current);
    }
  };

  const handleChatClose = useCallback((): void => {
    switchMode("playing");
    if (
      gameContainerRef.current &&
      inputManager.getActiveDevice() === "keyboard"
    ) {
      setPointerLockOnElement(gameContainerRef.current);
    }
  }, [setPointerLockOnElement, switchMode]);

  const handleMenuOpenChange = useCallback(
    (open: boolean): void => {
      if (!open) {
        if (!sceneReady || lost) return;
        switchMode("playing");
        if (
          gameContainerRef.current &&
          inputManager.getActiveDevice() === "keyboard"
        ) {
          setPointerLockOnElement(gameContainerRef.current);
        }
      } else {
        switchMode("menu");
      }
    },
    [setPointerLockOnElement, switchMode, sceneReady, lost],
  );

  return (
    <div
      data-input={activeDevice}
      inert={!sceneReady}
      className={`${css.gameContainer} ${shouldHideCursor ? css.hideCursor : ""}`}
      onClick={handleContainerClick}
    >
      <GameCanvas
        frameloop="never"
        ref={bindCanvas}
        dpr={dpr}
        onSceneReady={sceneReady || lost ? undefined : onSceneReady}
      >
        <FrameDriver
          playing={mode === "playing" && sceneReady && !lost}
          menuOpen={menuOpen}
          minimum={minimum}
          maximum={maximum}
          initialHeight={sceneHeight}
          onHeight={onHeight}
        />
        {measuring && (
          <Diagnostics sceneHeight={sceneHeight} onCapture={setCapture} />
        )}
        <GameScene
          active={mode === "playing"}
          sceneHeight={sceneHeight}
          outputHeight={outputHeight}
          generation={generation}
        >
          <InputTicker
            readLockMode={readLockMode}
            menuOpen={menuOpen}
            onHeld={setHeld}
            onMenu={handleMenuAction}
            onButton={(button) => {
              if (!sceneReady || lost) return;
              if (modeRef.current === "menu")
                navigate(button, handleMenuAction);
              else if (modeRef.current === "chat") {
                if (button === 1 || button === 8) handleChatClose();
                else
                  window.dispatchEvent(
                    new CustomEvent("chatpad", { detail: button }),
                  );
              } else if (button === 9) handleMenuAction();
              else if (button === 8) switchMode("chat");
            }}
          />
        </GameScene>
        {sceneReady && gameConfig.showFps && <Stats className={css.stats} />}
        {sceneReady && gameConfig.showPerf && (
          <Suspense fallback={null}>
            <Perf position="top-left" />
          </Suspense>
        )}
      </GameCanvas>

      <Reticle />
      {measuring && (
        <Panel as="aside" aria-label="Performance" className={css.diagnostics}>
          <output id="diagnostics" aria-live="off">
            Collecting frame data…
          </output>
        </Panel>
      )}
      <div className={hud.bottom}>
        {mode === "playing" && sceneReady && !lost && (
          <div className={hud.prompt} role="status">
            <Kbd>
              {activeDevice === "touch"
                ? "Use"
                : hint("interact", activeDevice)}
            </Kbd>
            <span ref={interactionPromptElement} />
          </div>
        )}
        <RangeHUD />
        {mode === "playing" && (
          <ChallengeHUD
            charge={
              activeDevice === "touch"
                ? "Throw"
                : hint("chargeThrow", activeDevice)
            }
          />
        )}
      </div>

      {touchActive && (
        <TouchControls
          tilt={tilt}
          held={held}
          menu={handleMenuAction}
          chat={() => switchMode("chat")}
        />
      )}
      {menuOpen && sceneReady && !lost && activeDevice !== "touch" && (
        <ControlHints held={held} device={activeDevice} />
      )}

      {/* Throw charge meter - visibility and fill driven by EquipmentController */}
      <div
        id="throw-meter"
        className={css.throwMeter}
        style={{ display: "none" }}
      >
        <div className={`tk-meter-track ${css.throwMeterFillContainer}`}>
          <div
            id="throw-meter-fill"
            className={`tk-meter-indicator ${css.throwMeterFill}`}
          />
        </div>
      </div>

      <ChatOverlay
        active={mode === "chat"}
        onClose={handleChatClose}
        isMenuOpen={mode === "menu"}
      />

      <GameMenu
        tilt={tilt}
        sceneHeight={sceneHeight}
        capture={capture}
        lost={lost}
        loading={!sceneReady || lost}
        open={menuOpen}
        onOpenChange={handleMenuOpenChange}
      />
    </div>
  );
}
