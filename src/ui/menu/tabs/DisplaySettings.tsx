import { useEffect, useState } from "react";
import { FPS_OPTIONS } from "@/engine/rendering/settings";
import { gameConfig, updateConfig } from "@/config";
import { MENU_FPS, SCENE_HEIGHTS } from "@/constants/render";
import { useRenderResolution } from "@/engine/rendering/useRenderResolution";
import { SettingsGroup } from "@/ui/menu/SettingDetails";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

import { Picker, Toggle, Slider } from "./GraphicsControls";
function Fullscreen() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const supported =
    document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
  return (
    <div className={styles.paramRow}>
      <SettingSwitch
        aria-label="Fullscreen"
        checked={full}
        disabled={!supported}
        onCheckedChange={async (next) => {
          setError(false);
          try {
            if (next) await document.documentElement.requestFullscreen();
            else await document.exitFullscreen();
          } catch {
            setError(true);
          }
        }}
      >
        Fullscreen
      </SettingSwitch>
      {(!supported || error) && (
        <span className={styles.hint} role="status">
          {error
            ? "Fullscreen request declined."
            : "Fullscreen is unavailable in this browser."}
        </span>
      )}
    </div>
  );
}
function frameOptions(zero: string) {
  return FPS_OPTIONS.map((value) => ({
    value,
    label: value ? `${value} FPS` : zero,
  }));
}

export function Display({
  resolution: r,
}: {
  resolution: ReturnType<typeof useRenderResolution>;
}) {
  const mode = gameConfig.resolutionMode;
  const auto = mode === "auto";
  const top = Math.max(1, r.heights.length - 1);
  const floors = SCENE_HEIGHTS.filter((h) => h <= r.maximum);
  const capped =
    gameConfig.frameLimit &&
    (!gameConfig.targetFps || gameConfig.frameLimit < gameConfig.targetFps);
  return (
    <SettingsGroup title="Display & resolution">
      <Picker
        label="Resolution mode"
        value={mode}
        items={
          [
            { value: "auto", label: "Auto · dynamic resolution" },
            { value: "native", label: "Native" },
            { value: "scale", label: "Manual · percentage" },
            { value: "fixed", label: "Fixed height" },
          ] as const
        }
        onChange={(next) => updateConfig("resolutionMode", next)}
      />
      {(auto || mode === "fixed") && (
        <SettingSlider
          label={auto ? "Maximum resolution" : "Scene resolution"}
          readout={
            gameConfig.sceneHeight === "native"
              ? "Native"
              : `${gameConfig.sceneHeight}p${gameConfig.sceneHeight > r.nativeHeight ? ` · using ${r.nativeHeight}p` : ""}`
          }
          min={0}
          max={top}
          step={1}
          disabled={r.heights.length === 1}
          value={
            r.maximum === r.nativeHeight
              ? top
              : r.heights.indexOf(gameConfig.sceneHeight)
          }
          onChange={(i) => updateConfig("sceneHeight", r.heights[i])}
        />
      )}
      {auto && (
        <>
          <SettingSlider
            label="Minimum resolution"
            readout={`${r.minimum}p`}
            min={0}
            max={Math.max(1, floors.length - 1)}
            step={1}
            disabled={floors.length <= 1}
            value={Math.max(0, floors.indexOf(gameConfig.minHeight))}
            onChange={(i) => updateConfig("minHeight", floors[i])}
          />
          <Picker
            label="Target FPS"
            value={gameConfig.targetFps}
            items={frameOptions("Display refresh rate")}
            onChange={(v) => updateConfig("targetFps", v)}
          />
          <span className={styles.hint}>
            Auto adjusts during play.{" "}
            {capped
              ? `The frame limit caps the target at ${gameConfig.frameLimit} FPS.`
              : "The target follows the display when its refresh rate is lower."}
          </span>
        </>
      )}
      {mode === "scale" && (
        <Slider
          label="Render scale"
          name="renderScale"
          min={25}
          max={100}
          step={5}
          unit=" %"
        />
      )}
      <Picker
        label="Frame rate limit"
        value={gameConfig.frameLimit}
        items={frameOptions("Uncapped")}
        onChange={(v) => updateConfig("frameLimit", v)}
      />
      <span className={styles.hint}>
        The game runs at up to {MENU_FPS} FPS while the menu is open.
      </span>
      <Slider
        name="fov"
        label="Vertical field of view"
        min={50}
        max={100}
        step={1}
        unit="°"
      />
      <Fullscreen />
      <Toggle
        name="reduceBackground"
        label="Reduce background rendering"
        hint="Limit the game to 30 FPS during chat and 5 FPS in hidden tabs."
      />
    </SettingsGroup>
  );
}
