import type { InputSource } from "./InputSource";
import {
  BUTTON_ACTIONS,
  clearFrame,
  createEmptyFrame,
  type ActiveDevice,
  type ButtonAction,
  type ButtonTransition,
  type InputFrame,
} from "./actions";

// Clamp analog integration after hitches. Never stretch a mouse delta by dt.
const MAX_FRAME_DT = 1 / 30;
const MAX_PENDING_CHANGES = 128;

interface SourceState {
  source: InputSource;
  frame: InputFrame;
  blocked: Set<ButtonAction>;
}

export class InputManager {
  private readonly sources: SourceState[] = [];
  private readonly currentFrame = createEmptyFrame();
  private readonly pending: (ButtonTransition & { from: SourceState })[] = [];
  private readonly changes: ButtonTransition[] = [];
  private gameplayActive = true;
  private activeDevice: ActiveDevice = "keyboard";
  private readonly deviceListeners = new Set<(device: ActiveDevice) => void>();

  constructor(sources: InputSource[] = []) {
    for (const source of sources) this.registerSource(source);
  }

  public registerSource(source: InputSource): void {
    this.sources.push({
      source,
      frame: createEmptyFrame(),
      blocked: new Set(),
    });
  }

  public connect(): () => void {
    const unsubs = this.sources.map((from) =>
      from.source.connect({
        isGameplayActive: () => this.gameplayActive,
        button: (action, down, time) => {
          if (!this.gameplayActive && action !== "menu") return;
          // A partial history could release the wrong item. Cancel the gesture
          // instead of replaying a truncated prefix after a long stall.
          if (this.pending.length >= MAX_PENDING_CHANGES) return this.reset();
          this.pending.push({ from, action, down, time });
        },
        cancel: () => this.reset(),
      }),
    );
    return () => {
      for (const unsubscribe of unsubs) unsubscribe();
      this.reset();
    };
  }

  public setGameplayActive(active: boolean): void {
    if (this.gameplayActive === active) return;
    this.gameplayActive = active;
    this.reset();
    // A pad may have been unavailable for polling while chat was open.
    // A real event or a neutral poll re-arms each button individually.
    if (active) {
      for (const { blocked } of this.sources) {
        for (const action of BUTTON_ACTIONS) {
          if (action !== "menu") blocked.add(action);
        }
      }
    }
  }

  /** Read-only until the next update or cancellation. Both edges may occur. */
  public get transitions(): readonly ButtonTransition[] {
    return this.changes;
  }

  private mergeButton(action: ButtonAction, time: number): void {
    let down = false;
    for (const state of this.sources) {
      if (state.frame.buttons[action]) {
        down = true;
        break;
      }
    }
    if (down === this.currentFrame.buttons[action]) return;
    this.currentFrame.buttons[action] = down;
    this.changes.push({ action, down, time });
  }

  public update(dt: number): void {
    const clampedDt = Math.min(Math.max(dt, 0), MAX_FRAME_DT);
    const frame = this.currentFrame;
    frame.moveX = frame.moveY = frame.lookYaw = frame.lookPitch = 0;
    this.changes.length = 0;

    // Replay event sources against the last observed state of all other
    // devices. A second binding cannot release an action still held elsewhere.
    let active: ActiveDevice | undefined;
    let lastPress: ActiveDevice | undefined;
    for (const { from, action, down, time } of this.pending) {
      from.blocked.delete(action);
      from.frame.buttons[action] = down;
      this.mergeButton(action, time);
      if (down)
        lastPress = from.source.id === "keyboard" ? "keyboard" : "gamepad";
    }
    this.pending.length = 0;

    // Poll all devices before reconciling buttons, so switching between
    // Gamepad and HID in one sample cannot synthesize a release/press pair.
    for (const { source, frame: sample, blocked } of this.sources) {
      clearFrame(sample);
      source.sample(sample, clampedDt);
      let hasActivity = false;
      for (const action of BUTTON_ACTIONS) {
        if (!sample.buttons[action]) {
          blocked.delete(action);
          continue;
        }
        if (!this.gameplayActive && action !== "menu") blocked.add(action);
        if (blocked.has(action)) sample.buttons[action] = false;
        else hasActivity = true;
      }

      if (this.gameplayActive) {
        frame.lookYaw += sample.lookYaw;
        frame.lookPitch += sample.lookPitch;
        frame.moveX += sample.moveX;
        frame.moveY += sample.moveY;
        hasActivity ||=
          Math.abs(sample.lookYaw) > 0.0001 ||
          Math.abs(sample.lookPitch) > 0.0001 ||
          Math.abs(sample.moveX) > 0.05 ||
          Math.abs(sample.moveY) > 0.05;
      }

      if (hasActivity) {
        if (source.id === "keyboard") active = "keyboard";
        else if (source.id === "gamepad" || source.id === "dualsense")
          active = "gamepad";
      }
    }
    const time = performance.now();
    for (const action of BUTTON_ACTIONS) this.mergeButton(action, time);
    const moveLen = Math.hypot(frame.moveX, frame.moveY);
    if (moveLen > 1) {
      frame.moveX /= moveLen;
      frame.moveY /= moveLen;
    }
    const device = lastPress ?? active;
    if (device) this.setActiveDevice(device);
  }

  public getFrame(): Readonly<InputFrame> {
    return this.currentFrame;
  }

  public pressed(action: ButtonAction): boolean {
    return this.currentFrame.buttons[action];
  }

  public justPressed(action: ButtonAction): boolean {
    return this.changes.some(
      (change) => change.action === action && change.down,
    );
  }

  public justReleased(action: ButtonAction): boolean {
    return this.changes.some(
      (change) => change.action === action && !change.down,
    );
  }

  public getActiveDevice(): ActiveDevice {
    return this.activeDevice;
  }

  public setActiveDevice(device: ActiveDevice): void {
    if (this.activeDevice === device) return;
    this.activeDevice = device;
    this.deviceListeners.forEach((listener) => listener(device));
  }

  public subscribeActiveDevice(
    listener: (device: ActiveDevice) => void,
  ): () => void {
    this.deviceListeners.add(listener);
    return () => {
      this.deviceListeners.delete(listener);
    };
  }

  public reset(): void {
    this.pending.length = 0;
    this.changes.length = 0;
    clearFrame(this.currentFrame);
    for (const { source, frame, blocked } of this.sources) {
      // A held polled button must go neutral before it can act after a pause.
      for (const action of BUTTON_ACTIONS) {
        if (frame.buttons[action]) blocked.add(action);
      }
      clearFrame(frame);
      source.reset();
    }
  }
}
