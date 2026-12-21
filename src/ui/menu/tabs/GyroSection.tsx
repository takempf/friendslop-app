import { useState, useEffect } from "react";
import {
  gameConfig,
  updateConfig,
  DUALSENSE_GYRO_MODES,
  type DualSenseGyroMode,
} from "@/config";
import { dualSenseHidSource } from "@/engine/input/dualsenseSource";
import { Badge, Button, Eyebrow, Field, Select } from "tk-design-system";
import { SettingDetails } from "@/ui/menu/SettingDetails";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

const GYRO_MODE_LABELS: Record<DualSenseGyroMode, string> = {
  aiming: "While Aiming (Hold L2)",
  always: "Always On",
  disabled: "Disabled",
};

const GYRO_MODE_OPTIONS = DUALSENSE_GYRO_MODES.map((value) => ({
  value,
  label: GYRO_MODE_LABELS[value],
}));

/** DualSense motion controls: pairing, status, and gyro tuning. */
export function GyroSection() {
  const [dsState, setDsState] = useState(() => dualSenseHidSource.getState());
  const [isPairing, setIsPairing] = useState(false);
  const [pairFailed, setPairFailed] = useState(false);

  useEffect(() => {
    return dualSenseHidSource.subscribeState(setDsState);
  }, []);

  const isWebHidSupported =
    typeof navigator !== "undefined" && Boolean(navigator.hid);
  const isGyroOff = gameConfig.dualsenseGyroMode === "disabled";

  const handlePair = async (): Promise<void> => {
    setIsPairing(true);
    setPairFailed(false);
    try {
      const paired = await dualSenseHidSource.requestPair();
      setPairFailed(!paired);
      if (paired) updateConfig("dualsenseHidEnabled", true);
    } finally {
      setIsPairing(false);
    }
  };

  // Releasing has to persist, or the next reload claims the controller again.
  const handleDisconnect = (): void => {
    updateConfig("dualsenseHidEnabled", false);
    dualSenseHidSource.detachDevice();
  };

  return (
    <div className={styles.section}>
      <Eyebrow as="h3">DualSense gyro</Eyebrow>

      <div className={styles.deviceRow}>
        <div className={styles.toggleLabelGroup}>
          <span className={styles.toggleLabel}>DualSense Gyro (WebHID)</span>
          <span className={dsState.connected ? styles.connected : styles.hint}>
            {dsState.connected
              ? `🎮 ${dsState.deviceName ?? "DualSense"} (${dsState.connectionType?.toUpperCase() ?? "HID"})`
              : isWebHidSupported
                ? "No DualSense connected"
                : "WebHID not supported in this browser"}
          </span>
        </div>

        <div className={styles.actions}>
          {dsState.batteryLevel !== null && (
            <Badge>
              {`🔋 ${dsState.batteryLevel}%${dsState.isCharging ? " ⚡" : ""}`}
            </Badge>
          )}
          {isWebHidSupported && (
            <Button
              variant={dsState.connected ? "default" : "primary"}
              size="sm"
              onClick={dsState.connected ? handleDisconnect : handlePair}
              disabled={isPairing}
            >
              {dsState.connected
                ? "Disconnect"
                : isPairing
                  ? "Pairing…"
                  : "Pair DualSense"}
            </Button>
          )}
        </div>
      </div>

      {pairFailed && (
        <span className={styles.hint}>
          Pairing cancelled or failed · connect the controller by USB or
          Bluetooth, then try again
        </span>
      )}

      <div className={styles.paramRow}>
        <Field.Root>
          <Field.Label>Gyro Aim Mode</Field.Label>
          <Select
            value={gameConfig.dualsenseGyroMode}
            onValueChange={(mode) => {
              if (mode !== null) updateConfig("dualsenseGyroMode", mode);
            }}
            items={GYRO_MODE_OPTIONS}
          />
        </Field.Root>
        <span className={styles.hint}>
          Motion aiming only while L2 is held, always on, or off
        </span>
      </div>

      <div className={styles.paramRow}>
        <span className={styles.hint}>
          {gameConfig.dualsenseHidEnabled
            ? "WebHID drives the sticks and buttons too, so the controller keeps working while it is claimed."
            : "WebHID is released — the controller runs through the standard Gamepad API. Pair again to re-enable gyro."}
        </span>
      </div>

      <SettingDetails title="Gyro settings">
        <div className={styles.paramRow}>
          <SettingSlider
            label="Gyro Sensitivity"
            readout={`${gameConfig.dualsenseGyroSensitivity.toFixed(1)}x`}
            value={gameConfig.dualsenseGyroSensitivity}
            onChange={(v) => updateConfig("dualsenseGyroSensitivity", v)}
            min={0.2}
            max={5.0}
            step={0.1}
            disabled={isGyroOff}
          />
          <span className={styles.hint}>
            Motion angular scaling multiplier for fine aim
          </span>
        </div>

        <SettingSwitch
          checked={gameConfig.dualsenseGyroInvertY}
          disabled={isGyroOff}
          onCheckedChange={(next) => updateConfig("dualsenseGyroInvertY", next)}
          aria-label="Invert Gyro Pitch"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Invert Gyro Pitch</span>
            <span className={styles.hint}>
              Flip vertical motion sensor direction
            </span>
          </span>
        </SettingSwitch>

        <div className={styles.toggleRow}>
          <div className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Recalibrate Gyro</span>
            <span className={styles.hint}>
              Place controller on flat surface to zero drift
            </span>
          </div>
          <Button
            variant="default"
            size="sm"
            onClick={() => dualSenseHidSource.recalibrate()}
            disabled={!dsState.connected || dsState.isCalibrating}
          >
            {dsState.isCalibrating ? "Calibrating…" : "Recalibrate"}
          </Button>
        </div>
      </SettingDetails>
    </div>
  );
}
