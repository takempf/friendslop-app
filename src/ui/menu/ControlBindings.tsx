import { useEffect, useState } from "react";
import { Button, Eyebrow, Kbd } from "tk-design-system";
import {
  controls,
  hint,
  labels,
  moveHint,
  rebind,
  resetPreferences,
  setPreference,
  usePreferences,
  type Control,
} from "@/engine/input/preferences";
import type { TiltControl } from "@/ui/controls/useTiltLook";
import { SettingSwitch } from "./SettingSwitch";
import { SettingSlider } from "./SettingSlider";
import styles from "./Settings.module.css";

export function ControlBindings({ tilt }: { tilt?: TiltControl }) {
  const preferences = usePreferences();
  const [capture, setCapture] = useState<{ action: Control; pad: boolean }>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!capture) return;
    const element = document.querySelector("[data-binding-capture]");
    const apply = (value: string | number) => {
      const reason = rebind(capture.action, value);
      setError(reason);
      if (!reason) setCapture(undefined);
    };
    const keyboard = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === "Escape") {
        setCapture(undefined);
        setError("");
      } else if (!capture.pad && !e.repeat) apply(e.code);
    };
    const mouse = (e: MouseEvent) => {
      if (
        capture.pad ||
        (e.target as Element)?.closest("[data-cancel-binding]")
      )
        return;
      e.stopImmediatePropagation();
      e.preventDefault();
      apply("Mouse" + e.button);
    };
    const button = (event: Event) => {
      const index = (event as CustomEvent<number>).detail;
      if (index === 9) setCapture(undefined);
      else if (capture.pad) apply(index);
    };
    window.addEventListener("keydown", keyboard, true);
    window.addEventListener("mousedown", mouse, true);
    element?.addEventListener("bindpad", button);
    return () => {
      window.removeEventListener("keydown", keyboard, true);
      window.removeEventListener("mousedown", mouse, true);
      element?.removeEventListener("bindpad", button);
    };
  }, [capture]);
  function binding(action: Control, pad: boolean) {
    const text = hint(action, pad ? "gamepad" : "keyboard");
    if (action === "menu" || text === "Left stick") return <Kbd>{text}</Kbd>;
    const armed = capture?.action === action && capture.pad === pad;
    return (
      <Button
        size="sm"
        aria-label={`Change ${labels[action]} ${pad ? "gamepad" : "keyboard"}`}
        data-binding-capture={armed ? "" : undefined}
        onClick={() => {
          setError("");
          setCapture({ action, pad });
        }}
      >
        {armed ? "Press…" : text}
      </Button>
    );
  }
  return (
    <>
      <div className={styles.section}>
        <Eyebrow as="h3">Mouse and controller</Eyebrow>
        <SettingSlider
          label="Mouse sensitivity"
          readout={preferences.mouse.toFixed(1) + "×"}
          min={0.2}
          max={3}
          step={0.1}
          value={preferences.mouse}
          onChange={(v) => setPreference("mouse", v)}
        />
        <SettingSwitch
          checked={preferences.invert}
          onCheckedChange={(v) => setPreference("invert", v)}
        >
          Invert mouse Y
        </SettingSwitch>
        <SettingSwitch
          checked={preferences.aimToggle}
          onCheckedChange={(v) => setPreference("aimToggle", v)}
        >
          Toggle controller aim
        </SettingSwitch>
        <Eyebrow as="h3">Touch</Eyebrow>
        <span className={styles.hint}>
          Drag on the action side to look. Push the stick to the edge to sprint,
          tap it to jump, or use Jump while moving. Tap Aim to keep aiming while
          firing.
        </span>
        {tilt?.supported && (
          <SettingSwitch
            checked={tilt.status === "on"}
            disabled={tilt.status === "asking"}
            onCheckedChange={tilt.toggle}
            aria-label="Tilt to look"
          >
            <span className={styles.toggleLabelGroup}>
              <span className={styles.toggleLabel}>Tilt to look</span>
              <span className={styles.hint} role="status">
                {tilt.status === "denied"
                  ? "Motion access is blocked. Allow it in your browser settings."
                  : tilt.status === "unavailable"
                    ? "This device has no motion sensor"
                    : "A green light shows while it's on. Tap it to center your grip."}
              </span>
            </span>
          </SettingSwitch>
        )}
        <SettingSwitch
          checked={preferences.leftHand}
          onCheckedChange={(v) => setPreference("leftHand", v)}
        >
          Left-handed actions
        </SettingSwitch>
        {(["touch", "size", "opacity"] as const).map((key, i) => (
          <SettingSlider
            key={key}
            label={["Look sensitivity", "Button size", "Opacity"][i]}
            readout={Math.round(100 * preferences[key]) + "%"}
            min={[0.3, 0.8, 0.25][i]}
            max={[2, 1.35, 1][i]}
            step={0.05}
            value={preferences[key]}
            onChange={(v) => setPreference(key, v)}
          />
        ))}
      </div>
      <div className={styles.section}>
        <Eyebrow as="h3">Bindings</Eyebrow>
        {capture && (
          <div
            role="status"
            style={{
              position: "sticky",
              top: 0,
              background: "var(--tk-surface)",
              zIndex: 2,
            }}
          >
            {error ||
              "Press a " +
                (capture.pad ? "button" : "key or mouse button") +
                " for " +
                labels[capture.action]}{" "}
            · Esc / Start cancels
            <Button
              data-cancel-binding=""
              onClick={() => setCapture(undefined)}
            >
              Cancel
            </Button>
          </div>
        )}
        <table className={styles.bindings} aria-label="Control bindings">
          <thead>
            <tr>
              <th>Action</th>
              <th>Keyboard &amp; mouse</th>
              <th>Gamepad</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Move</th>
              <td>{moveHint("keyboard")}</td>
              <td>Left stick</td>
            </tr>
            {controls.map((c) => (
              <tr key={c}>
                <th scope="row">{labels[c]}</th>
                <td>{binding(c, false)}</td>
                <td>{binding(c, true)}</td>
              </tr>
            ))}
            <tr>
              <th>Chat</th>
              <td>Enter</td>
              <td>View</td>
            </tr>
          </tbody>
        </table>
        <Button onClick={resetPreferences}>Reset input preferences</Button>
      </div>
    </>
  );
}
