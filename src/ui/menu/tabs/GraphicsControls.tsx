import { audioManager } from "@/engine/audio/AudioManager";
import {
  matchingPreset,
  type GraphicsSettings,
} from "@/engine/rendering/settings";
import { gameConfig, updateConfig, updateGraphics } from "@/config";
import { Field, Select, type Option } from "tk-design-system";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

export function Picker<T extends number | string>({
  label,
  items,
  value,
  onChange,
  disabled,
}: {
  label: string;
  items: readonly Option<T>[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Select
        aria-label={label}
        disabled={disabled}
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next !== null && next !== value) {
            onChange(next);
            audioManager.playMenu();
          }
        }}
      />
    </Field.Root>
  );
}

export function Preset({
  label,
  presets,
}: {
  label: string;
  presets: Record<string, Partial<GraphicsSettings>>;
}) {
  const current = matchingPreset(presets, gameConfig);
  const items: Option<string>[] = Object.keys(presets).map((value) => ({
    value,
    label: value,
  }));
  if (current === "Custom")
    items.push({ value: "Custom", label: "Custom", disabled: true });
  return (
    <Picker
      label={label}
      value={current}
      items={items}
      onChange={(name) => {
        if (presets[name]) updateGraphics(presets[name]);
      }}
    />
  );
}

type KeysOfType<T> = {
  [K in keyof GraphicsSettings]: GraphicsSettings[K] extends T ? K : never;
}[keyof GraphicsSettings];
export function Toggle({
  name,
  label,
  hint,
}: {
  name: KeysOfType<boolean>;
  label: string;
  hint?: string;
}) {
  return (
    <SettingSwitch
      checked={gameConfig[name]}
      aria-label={label}
      onCheckedChange={(checked) => updateConfig(name, checked)}
    >
      <span className={styles.toggleLabelGroup}>
        <span className={styles.toggleLabel}>{label}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </span>
    </SettingSwitch>
  );
}
export function Slider({
  name,
  label,
  min = 0,
  max = 1,
  step = 0.05,
  unit = "%",
}: {
  name: KeysOfType<number>;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  const value = gameConfig[name];
  return (
    <SettingSlider
      label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(n) => updateConfig(name, n)}
      readout={unit === "%" ? `${Math.round(value * 100)}%` : `${value}${unit}`}
    />
  );
}
