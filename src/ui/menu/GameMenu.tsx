import { useState, useCallback, type JSX } from "react";
import { Button, Dialog, Tabs } from "tk-design-system";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { audioManager } from "@/engine/audio/AudioManager";
import { useVoiceDiagnostics } from "./useVoiceDiagnostics";
import { AudioTab } from "./tabs/AudioTab";
import { ControlsTab } from "./tabs/ControlsTab";
import { PlayersTab } from "./tabs/PlayersTab";
import { DebugTab } from "./tabs/DebugTab";
import { GraphicsTab } from "./tabs/GraphicsTab";
import type { TimingCapture } from "@/app/Diagnostics";
import css from "./GameMenu.module.css";

const isLocalhost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1");

const LS_MASTER_VOL = "friendslop_masterVolume";
const LS_MASTER_MUTED = "friendslop_masterMuted";
const LS_MIC_MUTED = "friendslop_micMuted";

const TABS = [
  { value: "audio", label: "Audio" },
  { value: "controls", label: "Controls" },
  { value: "players", label: "Players" },
  { value: "graphics", label: "Graphics" },
  ...(isLocalhost ? [{ value: "debug", label: "Debug" }] : []),
];

export function GameMenu({
  capture,
  sceneHeight,
  lost = false,
  loading = false,
  open,
  onOpenChange,
}: {
  capture?: TimingCapture;
  sceneHeight?: number;
  lost?: boolean;
  loading?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): JSX.Element {
  const {
    sync,
    connectedPeers,
    audioBlocked,
    myName,
    myColorIndex,
    myEmojiIndex,
  } = useGameSync();

  const voice = useVoiceDiagnostics(sync);
  const [activeTab, setActiveTab] = useState("audio");

  // ── Audio state (persisted) ───────────────────────────────────
  const [masterVolume, setMasterVolume] = useState(() => {
    const saved = localStorage.getItem(LS_MASTER_VOL);
    return saved !== null ? Number(saved) : 100;
  });
  const [masterMuted, setMasterMuted] = useState(
    () => localStorage.getItem(LS_MASTER_MUTED) === "true",
  );
  const [micMuted, setMicMuted] = useState(
    () => localStorage.getItem(LS_MIC_MUTED) === "true",
  );

  // ── Per-peer audio state ──────────────────────────────────────
  const [peerVolumes, setPeerVolumes] = useState<Record<number, number>>({});
  const [peerMuted, setPeerMuted] = useState<Record<number, boolean>>({});

  const handleMasterVolume = useCallback((value: number): void => {
    setMasterVolume(value);
    localStorage.setItem(LS_MASTER_VOL, String(value));
    audioManager.setMasterVolume(value);
  }, []);

  const handleMasterMuted = useCallback((muted: boolean): void => {
    setMasterMuted(muted);
    localStorage.setItem(LS_MASTER_MUTED, String(muted));
    audioManager.setMasterMuted(muted);
  }, []);

  const handleMicMuted = useCallback((muted: boolean): void => {
    setMicMuted(muted);
    localStorage.setItem(LS_MIC_MUTED, String(muted));
    audioManager.setMicMuted(muted);
  }, []);

  const handlePeerVolume = useCallback((id: number, value: number): void => {
    setPeerVolumes((prev) => ({ ...prev, [id]: value }));
    audioManager.setPeerVolume(id, value);
  }, []);

  const handlePeerMuted = useCallback((id: number, muted: boolean): void => {
    setPeerMuted((prev) => ({ ...prev, [id]: muted }));
    audioManager.setPeerMuted(id, muted);
  }, []);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next, details) => {
        // Escape releases pointer lock. Only resume from an explicit user gesture.
        if (
          (!next &&
            (loading || document.querySelector("[data-binding-capture]"))) ||
          details.reason === "escape-key"
        ) {
          details.cancel();
          return;
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Popup size="sm" className={css.popup}>
        <div className={css.header}>
          <Dialog.Title className={css.title}>
            <img src="./friend-slop-3d.avif" alt="Friend Slop 3D" />
          </Dialog.Title>
          {lost && (
            <>
              <p role="alert">Graphics interrupted. Waiting for restoration.</p>
              <Button onClick={() => window.location.reload()}>Reload</Button>
            </>
          )}
          <Dialog.Close
            disabled={loading}
            render={<Button variant="primary" />}
          >
            {loading ? "Loading…" : "Play"}
          </Dialog.Close>
        </div>

        <Tabs.Root
          value={activeTab}
          onValueChange={(value) => {
            if (typeof value === "string" && value !== activeTab) {
              setActiveTab(value);
              audioManager.playMenu();
            }
          }}
          className={css.tabsRoot}
        >
          <Tabs.List
            className={css.tabList}
            aria-label="Game settings"
            onWheel={(event) => {
              if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
            }}
          >
            {TABS.map(({ value, label }) => (
              <Tabs.Tab key={value} value={value}>
                {label}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <Tabs.Panel value="audio">
            <AudioTab
              voice={voice}
              audioBlocked={audioBlocked}
              masterVolume={masterVolume}
              masterMuted={masterMuted}
              micMuted={micMuted}
              onMasterVolume={handleMasterVolume}
              onMasterMuted={handleMasterMuted}
              onMicMuted={handleMicMuted}
            />
          </Tabs.Panel>

          <Tabs.Panel value="controls">
            <ControlsTab />
          </Tabs.Panel>

          <Tabs.Panel value="players">
            <PlayersTab
              myName={myName}
              myColorIndex={myColorIndex}
              myEmojiIndex={myEmojiIndex}
              connectedPeers={connectedPeers}
              peerVolumes={peerVolumes}
              peerMuted={peerMuted}
              onPeerVolume={handlePeerVolume}
              onPeerMuted={handlePeerMuted}
            />
          </Tabs.Panel>

          <Tabs.Panel value="graphics">
            <GraphicsTab sceneHeight={sceneHeight} capture={capture} />
          </Tabs.Panel>

          {isLocalhost && (
            <Tabs.Panel value="debug">
              <DebugTab />
            </Tabs.Panel>
          )}
        </Tabs.Root>
      </Dialog.Popup>
    </Dialog.Root>
  );
}
