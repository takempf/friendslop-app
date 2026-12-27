import { useState, useEffect } from "react";
import { gameConfig, updateConfig, subscribeToConfig } from "@/config";
import { Eyebrow, Separator } from "tk-design-system";
import { SettingDetails } from "@/ui/menu/SettingDetails";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import { GyroSection } from "./GyroSection";
import type { TiltControl } from "@/ui/controls/useTiltLook";
import styles from "@/ui/menu/Settings.module.css";

import { ControlBindings } from "@/ui/menu/ControlBindings";

export function ControlsTab({ tilt }: { tilt?: TiltControl }) {
  const [, tick] = useState(0);
  const [gamepadName, setGamepadName] = useState<string | null>(null);

  useEffect(() => {
    return subscribeToConfig(() => tick((n) => n + 1));
  }, []);

  useEffect(() => {
    const updateGamepadStatus = (): void => {
      if (typeof navigator === "undefined" || !navigator.getGamepads) {
        setGamepadName(null);
        return;
      }
      const pads = Array.from(navigator.getGamepads());
      const connectedPad = pads.find((p): p is Gamepad =>
        Boolean(p && p.connected),
      );
      setGamepadName(connectedPad ? connectedPad.id : null);
    };

    updateGamepadStatus();
    window.addEventListener("gamepadconnected", updateGamepadStatus);
    window.addEventListener("gamepaddisconnected", updateGamepadStatus);
    const interval = setInterval(updateGamepadStatus, 1000);

    return (): void => {
      window.removeEventListener("gamepadconnected", updateGamepadStatus);
      window.removeEventListener("gamepaddisconnected", updateGamepadStatus);
      clearInterval(interval);
    };
  }, []);

  return (
    <>
      <div className={styles.section}>
        <Eyebrow as="h3">Camera</Eyebrow>
        <SettingSwitch
          checked={gameConfig.reduceCameraMotion}
          onCheckedChange={(next) => updateConfig("reduceCameraMotion", next)}
          aria-label="Reduce camera motion"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Reduce camera motion</span>
            <span className={styles.hint}>
              Disable sideways lean, sprint zoom and camera kick
            </span>
          </span>
        </SettingSwitch>
      </div>
      <Separator />
      <div className={styles.section}>
        <Eyebrow as="h3">Auto aim</Eyebrow>
        <span className={styles.hint}>
          Guide shots and throws toward nearby targets. The dot shows your aim
          and the ring follows the held item.
        </span>
        {(
          [
            ["autoAimMouse", "Mouse & keyboard"],
            ["autoAimGamepad", "Gamepad"],
            ["autoAimTouch", "Touch"],
          ] as const
        ).map(([key, device]) => (
          <SettingSwitch
            key={key}
            checked={gameConfig[key]}
            onCheckedChange={(next) => updateConfig(key, next)}
            aria-label={`Auto aim for ${device}`}
          >
            <span className={styles.toggleLabel}>{device}</span>
          </SettingSwitch>
        ))}
      </div>
      <Separator />
      <div className={styles.section}>
        <div className={styles.toggleRow}>
          <Eyebrow as="h3">Gamepad</Eyebrow>
          <span className={gamepadName ? styles.connected : styles.hint}>
            {gamepadName || "No gamepad detected"}
          </span>
        </div>

        <SettingSwitch
          checked={gameConfig.gamepadEnabled}
          onCheckedChange={(next) => updateConfig("gamepadEnabled", next)}
          aria-label="Enable Gamepad"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Enable Gamepad</span>
            <span className={styles.hint}>Allow standard controller input</span>
          </span>
        </SettingSwitch>

        <SettingDetails title="Stick settings">
          <SettingSwitch
            checked={gameConfig.gamepadInvertY}
            disabled={!gameConfig.gamepadEnabled}
            onCheckedChange={(next) => updateConfig("gamepadInvertY", next)}
            aria-label="Invert Y-Axis"
          >
            <span className={styles.toggleLabelGroup}>
              <span className={styles.toggleLabel}>Invert Y-Axis</span>
              <span className={styles.hint}>
                Invert vertical stick look direction
              </span>
            </span>
          </SettingSwitch>
          <div className={styles.paramRow}>
            <SettingSlider
              label="Stick Sensitivity"
              readout={`${gameConfig.gamepadLookSensitivity.toFixed(1)} rad/s`}
              value={gameConfig.gamepadLookSensitivity}
              onChange={(v) => updateConfig("gamepadLookSensitivity", v)}
              min={1.0}
              max={8.0}
              step={0.2}
              disabled={!gameConfig.gamepadEnabled}
            />
            <span className={styles.hint}>
              Turn rate for right stick at full deflection
            </span>
          </div>

          <div className={styles.paramRow}>
            <SettingSlider
              label="Response Curve"
              readout={
                gameConfig.gamepadLookCurve <= 1.2
                  ? `${gameConfig.gamepadLookCurve.toFixed(1)} Linear`
                  : gameConfig.gamepadLookCurve <= 1.8
                    ? `${gameConfig.gamepadLookCurve.toFixed(1)} Standard`
                    : `${gameConfig.gamepadLookCurve.toFixed(1)} Fine`
              }
              value={gameConfig.gamepadLookCurve}
              onChange={(v) => updateConfig("gamepadLookCurve", v)}
              min={1.0}
              max={2.5}
              step={0.1}
              disabled={!gameConfig.gamepadEnabled}
            />
            <span className={styles.hint}>
              Stick travel curve · Linear (1.0) to fine-aim (2.5)
            </span>
          </div>

          <div className={styles.paramRow}>
            <SettingSlider
              label="Stick Deadzone"
              readout={`${Math.round(gameConfig.gamepadDeadzone * 100)}%`}
              value={gameConfig.gamepadDeadzone}
              onChange={(v) => updateConfig("gamepadDeadzone", v)}
              min={0.02}
              max={0.35}
              step={0.01}
              disabled={!gameConfig.gamepadEnabled}
            />
            <span className={styles.hint}>
              Radial deadzone to eliminate stick drift
            </span>
          </div>
        </SettingDetails>
      </div>

      <Separator />

      <GyroSection />

      <Separator />

      <ControlBindings tilt={tilt} />
    </>
  );
}
