// Polled buttons have no sub-frame order. Resolve possession before item actions.
export const BUTTON_ACTIONS = [
  "interact",
  "secondary",
  "reload",
  "fire",
  "jump",
  "chargeThrow",
  "aim",
  "sprint",
  "crouch",
  "menu",
] as const;

export type ButtonAction = (typeof BUTTON_ACTIONS)[number];

/** One logical change. Times are in milliseconds on the local input clock. */
export interface ButtonTransition {
  readonly action: ButtonAction;
  readonly down: boolean;
  readonly time: number;
  /** A stick hold ends with deflection. A recognized tap has no hold duration. */
  readonly gesture?: "hold" | "tap";
}

/** A change to the merged movement axes between display samples. */
export interface MovementSample {
  readonly time: number;
  moveX: number;
  moveY: number;
}

export interface InputFrame {
  /** -1..1, analog magnitude preserved. Vector length clamped to 1 by the manager. */
  moveX: number;
  moveY: number;
  /** Radians to add to yaw/pitch this frame - already dt- and sensitivity-scaled. */
  lookYaw: number;
  lookPitch: number;
  buttons: Record<ButtonAction, boolean>;
}

export type ActiveDevice = "keyboard" | "gamepad" | "touch";

/** Frames are reused by the manager. */
export function createEmptyFrame(): InputFrame {
  const buttons = {} as Record<ButtonAction, boolean>;
  for (const action of BUTTON_ACTIONS) {
    buttons[action] = false;
  }
  return { moveX: 0, moveY: 0, lookYaw: 0, lookPitch: 0, buttons };
}

export function clearFrame(frame: InputFrame): void {
  frame.moveX = frame.moveY = frame.lookYaw = frame.lookPitch = 0;
  for (const action of BUTTON_ACTIONS) frame.buttons[action] = false;
}
