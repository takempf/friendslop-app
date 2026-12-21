import { useState, useEffect } from "react";
import { gameConfig, updateConfig, subscribeToConfig } from "@/config";
import { Accordion } from "tk-design-system";
import { SettingsGroup } from "@/ui/menu/SettingDetails";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

type ConfigKey = keyof typeof gameConfig;
type NumericConfigKey = {
  [K in ConfigKey]: (typeof gameConfig)[K] extends number ? K : never;
}[ConfigKey];

const PHYSICS_PARAMS: {
  key: NumericConfigKey;
  label: string;
  min: number;
  max: number;
  step: number;
}[] = [
  {
    key: "minThrowSpeed",
    label: "Min Throw Speed (m/s)",
    min: 0,
    max: 15,
    step: 0.125,
  },
  {
    key: "maxThrowSpeed",
    label: "Max Throw Speed (m/s)",
    min: 0,
    max: 20,
    step: 0.125,
  },
  { key: "throwArcDeg", label: "Throw Arc (°)", min: 0, max: 80, step: 1 },
  {
    key: "throwSpinMult",
    label: "Spin Multiplier",
    min: 0,
    max: 30,
    step: 0.5,
  },
  {
    key: "backboardRestitution",
    label: "Backboard Restitution",
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: "rimRestitution",
    label: "Rim Restitution",
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: "funnelStrength",
    label: "Net Deflection",
    min: 0,
    max: 0.5,
    step: 0.01,
  },
];

const AIM_ASSIST_PARAMS: {
  key: NumericConfigKey;
  label: string;
  min: number;
  max: number;
  step: number;
}[] = [
  {
    key: "aimAssistDiameter",
    label: "Shot Assist Diameter",
    min: 0.02,
    max: 0.8,
    step: 0.01,
  },
  {
    key: "aimAssistGrabDiameter",
    label: "Grab Assist Diameter",
    min: 0.1,
    max: 2.0,
    step: 0.05,
  },
  {
    key: "aimAssistSmoothing",
    label: "Circle Smoothing (λ)",
    min: 1,
    max: 30,
    step: 1,
  },
  {
    key: "aimAssistSlowdown",
    label: "Aim Slowdown",
    min: 0,
    max: 0.8,
    step: 0.05,
  },
  {
    key: "aimAssistMouseScale",
    label: "Mouse Throw Assist Scale",
    min: 0,
    max: 1.0,
    step: 0.05,
  },
  {
    key: "aimAssistStrength",
    label: "Yaw Assist Strength",
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    key: "aimAssistPitchStrength",
    label: "Pitch Assist Strength",
    min: 0,
    max: 1,
    step: 0.05,
  },
];

export function DebugTab() {
  const [, tick] = useState(0);

  useEffect(() => {
    return subscribeToConfig(() => tick((n) => n + 1));
  }, []);

  return (
    <Accordion.Root multiple>
      <SettingsGroup title="Physics">
        {PHYSICS_PARAMS.map(({ key, label, min, max, step }) => (
          <div key={key} className={styles.paramRow}>
            <SettingSlider
              label={label}
              readout={gameConfig[key].toFixed(3)}
              value={gameConfig[key]}
              onChange={(v) => updateConfig(key, v)}
              min={min}
              max={max}
              step={step}
            />
          </div>
        ))}
      </SettingsGroup>
      <SettingsGroup title="Aim Assist">
        <SettingSwitch
          checked={gameConfig.showAimAssistCircle}
          onCheckedChange={(next) => updateConfig("showAimAssistCircle", next)}
          aria-label="Show Assist Circles"
        >
          <span className={styles.toggleLabel}>Show Assist Circles</span>
        </SettingSwitch>

        <SettingSwitch
          checked={gameConfig.showTargetDebug}
          onCheckedChange={(next) => updateConfig("showTargetDebug", next)}
          aria-label="Show Target Debug"
        >
          <span className={styles.toggleLabel}>Show Target Debug</span>
        </SettingSwitch>

        {AIM_ASSIST_PARAMS.map(({ key, label, min, max, step }) => (
          <div key={key} className={styles.paramRow}>
            <SettingSlider
              label={label}
              readout={gameConfig[key].toFixed(2)}
              value={gameConfig[key]}
              onChange={(v) => updateConfig(key, v)}
              min={min}
              max={max}
              step={step}
            />
          </div>
        ))}
      </SettingsGroup>
    </Accordion.Root>
  );
}
