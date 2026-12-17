import { NavigationPad, navigate } from "@/input/navigation";
import { listenForInterruptions } from "@/input/interruption";
import { usePreferences, hint, moveHint } from "@/input/preferences";
import { EQUIPMENT } from "@/gameplay/equipment";
import { TouchControls } from "./TouchControls";
import { Kbd, Panel } from "tk-design-system";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { FiringRange } from "@/games/firingRange/FiringRange";
import { RangeHUD } from "@/games/firingRange/RangeHUD";
import {
  INPUT_PRIORITY,
  PHYSICS_PRIORITY,
  PHYSICS_STEP,
} from "@/gameplay/frameOrder";
import {
  lazy,
  Suspense,
  useRef,
  useState,
  useEffect,
  useCallback,
  type JSX,
} from "react";
import { useFrame } from "@react-three/fiber";
import { Stats } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import { HilltopFacility } from "@/level/HilltopFacility";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { RemotePlayers } from "@/components/3d/RemotePlayers/RemotePlayers";
import { EquipmentProvider, useEquipment } from "@/gameplay/EquipmentContext";
import { EquipmentSync } from "@/gameplay/EquipmentSync";
import { CRTRenderer } from "@/components/3d/CRTRenderer/CRTRenderer";
import { PartlyCloudySky } from "@/components/3d/PartlyCloudySky/PartlyCloudySky";
import { GameMenu } from "@/components/GameMenu/GameMenu";
import { ChatOverlay } from "@/components/ChatOverlay/ChatOverlay";
import { Reticle } from "@/components/HUD/Reticle/Reticle";
import { TargetingManager } from "@/targeting/TargetingManager";
import { usePointerLock } from "@/hooks/usePointerLock";
import { GRAVITY } from "@/constants/physics";
import { Diagnostics } from "./Diagnostics";
import { gameConfig } from "@/config";
import { useRenderResolution } from "@/hooks/useRenderResolution";
import { useActiveDevice, inputManager } from "@/input/useInput";

import { GameCanvas } from "./GameCanvas";
import css from "./Game.module.css";

const Perf = lazy(() =>
  import("r3f-perf").then(({ Perf }) => ({ default: Perf })),
);
type UiMode = "playing" | "chat" | "menu";

const IDLE_CURSOR_TIMEOUT_MS = 3000;

/** Sample once before look and targeting. Rapier consumes movement later. */
function InputTicker({
  onMenu,
  onButton,
  onHeld,
}: {
  onMenu: () => void;
  onButton: (button: number) => void;
  onHeld: (held: string | undefined) => void;
}): null {
  const [pad] = useState(() => new NavigationPad());
  const { heldEntityRef } = useEquipment();
  const previous = useRef(-1);
  useFrame((_, delta) => {
    inputManager.update(delta);
    const button = gameConfig.gamepadEnabled ? pad.poll() : undefined;
    if (button !== undefined) {
      inputManager.setActiveDevice("gamepad");
      onButton(button);
    } else if (inputManager.justPressed("menu")) onMenu();
    if (previous.current !== heldEntityRef.current) {
      previous.current = heldEntityRef.current;
      onHeld(EQUIPMENT[previous.current]?.kind);
    }
  }, INPUT_PRIORITY);
  return null;
}

export function Game(): JSX.Element {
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
  const [sceneReady, setSceneReady] = useState(false);
  const handleSceneReady = useCallback(() => {
    performance.mark("friendslop-scene");
    setSceneReady(true);
  }, []);
  const { locked, setPointerLockOnElement } = usePointerLock();
  const [mode, setMode] = useState<UiMode>("menu");
  const modeRef = useRef<UiMode>(mode);
  const activeDevice = useActiveDevice();
  const [isCursorHidden, setIsCursorHidden] = useState(false);

  const { dpr, sceneHeight, outputHeight } = useRenderResolution();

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
      className={`${css.gameContainer} ${shouldHideCursor ? css.hideCursor : ""}`}
      onClick={handleContainerClick}
    >
      <GameCanvas ref={bindCanvas} dpr={dpr} onSceneReady={handleSceneReady}>
        {gameConfig.diagnostics && <Diagnostics sceneHeight={sceneHeight} />}
        <PartlyCloudySky key={`sky-${generation}`} />
        <EquipmentProvider>
          <InputTicker
            onHeld={setHeld}
            onMenu={handleMenuAction}
            onButton={(button) => {
              if (lost) return;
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

          <FiringRangeProvider>
            <Physics
              gravity={[0, GRAVITY, 0]}
              timeStep={PHYSICS_STEP}
              updatePriority={PHYSICS_PRIORITY}
            >
              <TargetingManager />
              <HilltopFacility />
              <FirstPersonPlayer active={mode === "playing"} />
              <FiringRange active={mode === "playing"} />
              <RemotePlayers />
              <EquipmentSync />
            </Physics>
          </FiringRangeProvider>
        </EquipmentProvider>
        {(gameConfig.crtEnabled || gameConfig.ditherEnabled) && (
          <CRTRenderer
            key={`post-${generation}`}
            sceneHeight={sceneHeight}
            scanlines={outputHeight / 6}
          />
        )}
        {gameConfig.showFps && <Stats className={css.stats} />}
        {gameConfig.showPerf && (
          <Suspense fallback={null}>
            <Perf position="top-left" />
          </Suspense>
        )}
      </GameCanvas>

      <Reticle />
      {gameConfig.diagnostics && (
        <Panel as="aside" aria-label="Performance" className={css.diagnostics}>
          <output id="diagnostics">Collecting frame data…</output>
        </Panel>
      )}
      <RangeHUD />

      {mode === "playing" &&
        (activeDevice === "touch" ? (
          <TouchControls
            held={held}
            menu={handleMenuAction}
            chat={() => switchMode("chat")}
          />
        ) : (
          <Panel className={css.controls} as="aside" aria-label="Controls">
            <Kbd>{moveHint(activeDevice)}</Kbd>Move
            <Kbd>{hint("sprint", activeDevice)}</Kbd>Sprint
            <Kbd>{hint("interact", activeDevice)}</Kbd>
            {held ? "Use / drop" : "Pick up"}
            {held && (
              <>
                <Kbd>
                  {held === "gun"
                    ? hint("fire", activeDevice)
                    : "Hold " + hint("chargeThrow", activeDevice)}
                </Kbd>
                {held === "gun" ? "Fire" : "Charge throw"}
              </>
            )}
            <Kbd>{activeDevice === "keyboard" ? "Enter" : "View"}</Kbd>Chat
          </Panel>
        ))}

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
        lost={lost}
        loading={!sceneReady || lost}
        open={mode === "menu"}
        onOpenChange={handleMenuOpenChange}
      />
    </div>
  );
}
