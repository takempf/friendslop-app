import type { InputEvents, InputSource } from "@/engine/input/InputSource";
import { BUTTON_ACTIONS, type InputFrame } from "@/engine/input/actions";
import {
  DEFAULT_KEYBOARD_BINDINGS,
  type KeyBindings,
} from "@/engine/input/bindings";
import {
  isTextInputActive,
  subscribeToTextInput,
} from "@/engine/input/textInputMode";

import { getSettings } from "@/engine/input/preferences";
const MAX_DELTA_THRESHOLD = 300;
const DEFAULT_MOUSE_SENSITIVITY = 0.002;

export interface KeyboardMouseSourceOptions {
  bindings?: KeyBindings;
  mouseSensitivity?: number;
  observeMouse?: (event: MouseEvent, accepted: boolean) => void;
}

export class KeyboardMouseSource implements InputSource {
  public readonly id = "keyboard";

  private readonly bindings: KeyBindings;
  private readonly mouseSensitivity: number;
  private readonly observeMouse: KeyboardMouseSourceOptions["observeMouse"];
  private readonly heldKeys = new Set<string>();

  private moveX = 0;
  private moveY = 0;
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private isFirstMoveAfterLock = true;
  private isSafari = false;

  constructor(options: KeyboardMouseSourceOptions = {}) {
    this.observeMouse = options.observeMouse;
    this.bindings = options.bindings ?? DEFAULT_KEYBOARD_BINDINGS;
    this.mouseSensitivity =
      options.mouseSensitivity ?? DEFAULT_MOUSE_SENSITIVITY;

    if (
      typeof navigator !== "undefined" &&
      /^((?!chrome|android).)*safari/i.test(navigator.userAgent)
    ) {
      this.isSafari = true;
    }
  }

  public connect(events?: InputEvents): () => void {
    const held = (codes: string[]) =>
      codes.some((key) => this.heldKeys.has(key));
    const change = (code: string, down: boolean, time: number): void => {
      if (this.heldKeys.has(code) === down) return;
      if (down) this.heldKeys.add(code);
      else this.heldKeys.delete(code);
      const x =
        Number(held(this.bindings.right)) - Number(held(this.bindings.left));
      const y =
        Number(held(this.bindings.backward)) -
        Number(held(this.bindings.forward));
      if (x !== this.moveX || y !== this.moveY) {
        this.moveX = x;
        this.moveY = y;
        events?.move?.(x, y, time);
      }
      for (const action of BUTTON_ACTIONS) {
        const codes = this.bindings.buttons[action];
        if (!codes.includes(code)) continue;
        // Releasing one alias while another is held leaves the action down.
        if (codes.some((key) => key !== code && this.heldKeys.has(key)))
          continue;
        events?.button(action, down, time);
      }
    };
    const cancel = (): void => {
      this.reset();
      events?.cancel();
    };
    const isBoundKey = (code: string): boolean => {
      if (this.bindings.forward.includes(code)) return true;
      if (this.bindings.backward.includes(code)) return true;
      if (this.bindings.left.includes(code)) return true;
      if (this.bindings.right.includes(code)) return true;
      return Object.values(this.bindings.buttons).some((codes) =>
        codes.includes(code),
      );
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isTextInputActive()) return;
      // While a dialog is open Escape belongs to the dialog or its nested popup.
      if (events && !events.isGameplayActive()) return;
      if (isBoundKey(event.code)) {
        if (!event.repeat) change(event.code, true, event.timeStamp);
        // Prevent default for gameplay keys like Space or Arrow keys
        if (event.code === "Space") {
          event.preventDefault();
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent): void => {
      if (isTextInputActive()) return;
      change(event.code, false, event.timeStamp);
    };

    const handlePointerLockChange = (): void => {
      if (!document.pointerLockElement) return cancel();
      this.isFirstMoveAfterLock = true;
      this.mouseDeltaX = 0;
      this.mouseDeltaY = 0;
    };

    const handleMouseMove = (event: MouseEvent): void => {
      if (typeof document === "undefined" || !document.pointerLockElement) {
        return;
      }
      if (isTextInputActive()) return;

      const filtered =
        this.isFirstMoveAfterLock ||
        Math.abs(event.movementX) > MAX_DELTA_THRESHOLD ||
        Math.abs(event.movementY) > MAX_DELTA_THRESHOLD;
      this.isFirstMoveAfterLock = false;
      this.observeMouse?.(event, !filtered);
      if (filtered) return;

      const multiplier = this.isSafari ? 2.5 : 1;
      this.mouseDeltaX += (event.movementX || 0) * multiplier;
      this.mouseDeltaY += (event.movementY || 0) * multiplier;
    };

    const handleMouseDown = (event: MouseEvent): void => {
      if (document.pointerLockElement && !isTextInputActive())
        change(`Mouse${event.button}`, true, event.timeStamp);
    };
    const handleMouseUp = (event: MouseEvent): void => {
      change(`Mouse${event.button}`, false, event.timeStamp);
    };
    const handleVisibility = (): void => {
      if (document.hidden) cancel();
    };
    const unsubTextInput = subscribeToTextInput((active) => {
      if (active) cancel();
    });

    if (typeof window !== "undefined") {
      window.addEventListener("mousedown", handleMouseDown);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("blur", cancel);
      document.addEventListener("visibilitychange", handleVisibility);
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("keyup", handleKeyUp);
      document.addEventListener("pointerlockchange", handlePointerLockChange);
      document.addEventListener("mousemove", handleMouseMove);
    }

    return (): void => {
      unsubTextInput();
      if (typeof window !== "undefined") {
        window.removeEventListener("mousedown", handleMouseDown);
        window.removeEventListener("mouseup", handleMouseUp);
        window.removeEventListener("blur", cancel);
        document.removeEventListener("visibilitychange", handleVisibility);
        window.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("keyup", handleKeyUp);
        document.removeEventListener(
          "pointerlockchange",
          handlePointerLockChange,
        );
        document.removeEventListener("mousemove", handleMouseMove);
      }
    };
  }

  public sample(frame: InputFrame): void {
    if (isTextInputActive()) return;

    frame.moveX += this.moveX;
    frame.moveY += this.moveY;

    for (const action of BUTTON_ACTIONS) {
      if (this.bindings.buttons[action].some((k) => this.heldKeys.has(k))) {
        frame.buttons[action] = true;
      }
    }

    if (
      typeof document !== "undefined" &&
      document.pointerLockElement &&
      (this.mouseDeltaX !== 0 || this.mouseDeltaY !== 0)
    ) {
      const { mouse, invert } = getSettings();
      frame.lookYaw -= this.mouseDeltaX * this.mouseSensitivity * mouse;
      frame.lookPitch -=
        this.mouseDeltaY * this.mouseSensitivity * mouse * (invert ? -1 : 1);
      this.mouseDeltaX = 0;
      this.mouseDeltaY = 0;
    }
  }

  public reset(): void {
    this.heldKeys.clear();
    this.moveX = this.moveY = 0;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.isFirstMoveAfterLock = true;
  }
}
