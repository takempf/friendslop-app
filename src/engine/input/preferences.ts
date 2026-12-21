import { useSyncExternalStore } from "react";
import {
  DEFAULT_GAMEPAD_BINDINGS,
  DEFAULT_KEYBOARD_BINDINGS,
} from "./bindings";
import {
  BUTTON_ACTIONS,
  type ActiveDevice,
  type ButtonAction,
} from "./actions";
const key = "friendslop.controls.v1";
const moves = ["forward", "left", "backward", "right"] as const;
export const controls = [...moves, ...BUTTON_ACTIONS] as const;
export type Control = (typeof controls)[number];
export const labels: Record<Control, string> = {
  forward: "Forward",
  left: "Left",
  backward: "Back",
  right: "Right",
  fire: "Fire",
  reload: "Reload",
  secondary: "Function",
  jump: "Jump",
  crouch: "Crouch",
  interact: "Pick up / use / drop",
  chargeThrow: "Charge throw",
  aim: "Aim",
  sprint: "Sprint",
  menu: "Menu",
};
const defaults = {
  mouse: 1,
  invert: false,
  aimToggle: false,
  leftHand: false,
  size: 1,
  opacity: 0.78,
  touch: 1,
};
type Settings = typeof defaults;
export const keyboard = structuredClone(DEFAULT_KEYBOARD_BINDINGS);
export const pad = structuredClone(DEFAULT_GAMEPAD_BINDINGS);
const padNames = [
  "A",
  "B",
  "X",
  "Y",
  "LB",
  "RB",
  "LT",
  "RT",
  "View",
  "Start",
  "L3",
  "R3",
  "↑",
  "↓",
  "←",
  "→",
];
const listeners = new Set<() => void>();
let settings = { ...defaults };
export function getSettings() {
  return settings;
}
export function usePreferences() {
  return useSyncExternalStore(subscribe, getSettings);
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
function keys(c: Control) {
  return c in keyboard.buttons
    ? keyboard.buttons[c as ButtonAction]
    : keyboard[c as (typeof moves)[number]];
}
export function hint(c: Control, device: ActiveDevice) {
  if (device === "touch") return labels[c];
  if (device === "gamepad")
    return padNames[pad.buttons[c as ButtonAction]] ?? "Left stick";
  return keys(c)
    .map((k) =>
      k
        .replace(/^Key/, "")
        .replace(/^Digit/, "")
        .replace("ShiftLeft", "Shift")
        .replace("Mouse0", "LMB")
        .replace("Mouse2", "RMB"),
    )
    .join(" / ");
}
export function moveHint(device: ActiveDevice) {
  return device === "keyboard"
    ? moves.map((c) => hint(c, device)).join("")
    : device === "touch"
      ? "Drag"
      : "Left stick";
}
function save() {
  settings = { ...settings };
  try {
    localStorage.setItem(key, JSON.stringify({ settings, keyboard, pad }));
  } catch {
    /* Session-only preferences in restricted storage. */
  }
  listeners.forEach((cb) => cb());
}
export function setPreference<K extends keyof Settings>(k: K, v: Settings[K]) {
  settings[k] = v;
  save();
}
export function rebind(c: Control, value: string | number) {
  if (typeof value === "string") {
    if (["Escape", "Enter", "Tab"].includes(value) || c === "menu" || !value)
      return "Reserved for navigation";
    const conflict = controls.find(
      (other) => other !== c && keys(other).includes(value),
    );
    if (conflict) return "Already assigned to " + labels[conflict];
    keys(c).splice(0, keys(c).length, value);
  } else {
    if (
      !(c in pad.buttons) ||
      value === 8 ||
      value === 9 ||
      !padNames[value] ||
      c === "menu"
    )
      return "Reserved for navigation";
    const primary = (a: Control) => a === "fire" || a === "chargeThrow";
    const conflict = BUTTON_ACTIONS.find(
      (other) =>
        other !== c &&
        !(primary(other) && primary(c)) &&
        pad.buttons[other] === value,
    );
    if (conflict) return "Already assigned to " + labels[conflict];
    pad.buttons[c as ButtonAction] = value;
    if (primary(c)) pad.buttons.fire = pad.buttons.chargeThrow = value;
  }
  save();
  return "";
}
export function resetPreferences() {
  Object.assign(keyboard, structuredClone(DEFAULT_KEYBOARD_BINDINGS));
  Object.assign(pad, structuredClone(DEFAULT_GAMEPAD_BINDINGS));
  settings = { ...defaults };
  save();
}
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved) return;
    for (const c of controls) {
      const codes = saved.keyboard.buttons[c] ?? saved.keyboard[c];
      if (
        !Array.isArray(codes) ||
        !codes.length ||
        !codes.every((k: unknown) => typeof k === "string" && k.length < 32)
      )
        return;
    }
    if (
      BUTTON_ACTIONS.some(
        (c) =>
          !Number.isInteger(saved.pad.buttons[c]) ||
          !padNames[saved.pad.buttons[c]],
      )
    )
      return;
    for (const [k, v] of Object.entries(defaults)) {
      const value = saved.settings[k];
      if (
        typeof v !== typeof value ||
        (typeof value === "number" &&
          (!Number.isFinite(value) || value < 0.1 || value > 3))
      )
        return;
    }
    Object.assign(keyboard, saved.keyboard);
    Object.assign(pad, saved.pad);
    settings = saved.settings;
  } catch {
    /* Use defaults for invalid or unavailable storage. */
  }
}
restore();
