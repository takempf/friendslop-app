import { dualSenseHidSource } from "./dualsenseSource";
import { isDualSenseGamepadId } from "./dualsense/dualsenseReport";

const STICK_THRESHOLD = 0.65;

export class NavigationPad {
  private previous = 0;
  // Start may have already resumed play before the next gameplay sample.
  get startHeld() {
    return Boolean(this.previous & (1 << 9));
  }

  poll() {
    // Same split as gameplay: a live HID stream stands in for the DualSense's
    // Gamepad API entry, which may be frozen; other pads still navigate.
    const hid = dualSenseHidSource.livePad();
    let pad: Gamepad | undefined;
    for (const candidate of navigator.getGamepads?.() ?? [])
      if (
        candidate?.connected &&
        candidate.mapping === "standard" &&
        !(hid && isDualSenseGamepadId(candidate.id))
      ) {
        pad = candidate;
        break;
      }
    let next = 0;
    for (let i = 0; i < 16; i++) {
      const button = pad?.buttons[i];
      if (
        button?.pressed ||
        (button?.value ?? 0) > 0.5 ||
        (hid?.buttons[i] ?? 0) > 0.5
      )
        next |= 1 << i;
    }
    for (const axes of [pad?.axes, hid?.axes]) {
      if (!axes) continue;
      if (axes[0] < -STICK_THRESHOLD) next |= 1 << 14;
      if (axes[0] > STICK_THRESHOLD) next |= 1 << 15;
      if (axes[1] < -STICK_THRESHOLD) next |= 1 << 12;
      if (axes[1] > STICK_THRESHOLD) next |= 1 << 13;
    }
    const pressed = next & ~this.previous;
    this.previous = next;
    if (pressed & (1 << 9)) return 9;
    if (pressed & (1 << 8)) return 8;
    return pressed ? 31 - Math.clz32(pressed & -pressed) : undefined;
  }
}
const key = (el: Element, name: string) =>
  el.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: name,
      code: name,
      bubbles: true,
      cancelable: true,
    }),
  );
export function navigate(button: number, resume: () => void) {
  const capture = document.querySelector<HTMLElement>("[data-binding-capture]");
  if (capture) {
    capture.dispatchEvent(new CustomEvent("bindpad", { detail: button }));
    return;
  }
  const popup = Array.from(
    document.querySelectorAll<HTMLElement>('[role="listbox"],[role="menu"]'),
  ).find(
    (el) =>
      !el.closest(
        '[hidden],[inert],[aria-hidden="true"],[data-closed],[data-ending-style]',
      ),
  );
  const root = popup ?? document.querySelector<HTMLElement>('[role="dialog"]');
  if (!root) return;
  const active = document.activeElement;
  if (button === 1 || button === 9) {
    if (popup) key(active ?? popup, "Escape");
    else resume();
    return;
  }
  const direction = button === 12 || button === 14 ? -1 : 1;
  if (popup) {
    if (button === 0) key(active ?? popup, "Enter");
    else if (button >= 12 && button <= 15)
      key(active ?? popup, direction === 1 ? "ArrowDown" : "ArrowUp");
    return;
  }
  if (button === 0 && active instanceof HTMLElement && root.contains(active)) {
    if (active.matches('[role="combobox"]')) key(active, "ArrowDown");
    else active.click();
    return;
  }
  if (button < 12 || button > 15) return;
  if (
    active instanceof HTMLInputElement &&
    active.type === "range" &&
    button >= 14
  ) {
    const change = Number(active.step) || 1;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(active, String(active.valueAsNumber + direction * change));
    active.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  const items = Array.from(
    root.querySelectorAll<HTMLElement>(
      'button,a[href],input[type="range"],[role="switch"],[role="combobox"]',
    ),
  ).filter(
    (el) =>
      !el.closest(
        '[hidden],[inert],[aria-hidden="true"],[data-ending-style],[disabled],[aria-disabled="true"]',
      ),
  );
  if (!items.length) return;
  const i = items.indexOf(active as HTMLElement);
  const el = items[i < 0 ? 0 : (i + direction + items.length) % items.length];
  el.focus();
  el.scrollIntoView?.({ block: "nearest" });
}
