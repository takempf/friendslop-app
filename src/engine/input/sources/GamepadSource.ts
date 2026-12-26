import type { InputEvents, InputSource } from "@/engine/input/InputSource";
import type { InputFrame } from "@/engine/input/actions";
import {
  DEFAULT_GAMEPAD_BINDINGS,
  type GamepadBindings,
} from "@/engine/input/bindings";
import { PadSampler, type PadSnapshot } from "@/engine/input/padSampling";
import {
  NO_AIM_MODULATION,
  type AimModulation,
} from "@/engine/input/aimModulation";
import { isTextInputActive } from "@/engine/input/textInputMode";
import { isDualSenseGamepadId } from "@/engine/input/dualsense/dualsenseReport";
import { gameConfig } from "@/config";

export type GamepadConfig = Pick<
  typeof gameConfig,
  | "gamepadEnabled"
  | "gamepadLookSensitivity"
  | "gamepadLookCurve"
  | "gamepadDeadzone"
  | "gamepadInvertY"
>;

export interface GamepadSourceOptions {
  bindings?: GamepadBindings;
  getGamepads?: () => (Gamepad | null)[];
  getConfig?: () => GamepadConfig;
  getAimModulation?: () => AimModulation;
  /**
   * True while DualSenseHidSource is reading live reports from a DualSense.
   * Its Gamepad API entry is then skipped: on Bluetooth that entry freezes at
   * rest once WebHID switches the pad to its full report, and where it does
   * not freeze, reading it too would count the controller twice. Keyed on live
   * reports, not on holding the device, so a claim that yields no usable
   * reports leaves the pad to this source.
   */
  getIsHidLive?: () => boolean;
}

export class GamepadSource implements InputSource {
  public readonly id = "gamepad";

  private readonly bindings: GamepadBindings;
  private readonly getGamepads: () => (Gamepad | null)[];
  private readonly getConfig: () => GamepadConfig;
  private readonly getAimModulation: () => AimModulation;
  private readonly getIsHidLive: () => boolean;

  private readonly sampler = new PadSampler();
  private hasWarnedNonStandard = false;

  constructor(options: GamepadSourceOptions = {}) {
    this.bindings = options.bindings ?? DEFAULT_GAMEPAD_BINDINGS;
    this.getGamepads =
      options.getGamepads ??
      ((): (Gamepad | null)[] => {
        if (typeof navigator !== "undefined" && navigator.getGamepads) {
          return Array.from(navigator.getGamepads());
        }
        return [];
      });
    this.getConfig =
      options.getConfig ??
      ((): GamepadConfig => ({
        gamepadEnabled: gameConfig.gamepadEnabled,
        gamepadLookSensitivity: gameConfig.gamepadLookSensitivity,
        gamepadLookCurve: gameConfig.gamepadLookCurve,
        gamepadDeadzone: gameConfig.gamepadDeadzone,
        gamepadInvertY: gameConfig.gamepadInvertY,
      }));
    this.getAimModulation =
      options.getAimModulation ?? ((): AimModulation => NO_AIM_MODULATION);
    this.getIsHidLive = options.getIsHidLive ?? ((): boolean => false);
  }

  public connect(events?: InputEvents): () => void {
    const handleDisconnect = (): void => {
      this.reset();
      events?.cancel();
    };

    if (typeof window !== "undefined") {
      window.addEventListener("gamepaddisconnected", handleDisconnect);
    }

    return (): void => {
      if (typeof window !== "undefined") {
        window.removeEventListener("gamepaddisconnected", handleDisconnect);
      }
    };
  }

  public sample(frame: InputFrame, dt: number): void {
    if (isTextInputActive()) return;

    const config = this.getConfig();
    if (!config.gamepadEnabled) return;

    const hidLive = this.getIsHidLive();
    const pad = this.getGamepads().find(
      (p): p is Gamepad =>
        p !== null && p.connected && !(hidLive && isDualSenseGamepadId(p.id)),
    );
    if (!pad) return;

    if (pad.mapping !== "standard") {
      if (!this.hasWarnedNonStandard) {
        console.warn(
          `[GamepadSource] Unsupported non-standard gamepad mapping: "${pad.mapping}". Only standard mapping is supported.`,
        );
        this.hasWarnedNonStandard = true;
      }
      return;
    }

    const snapshot: PadSnapshot = {
      axes: pad.axes,
      buttons: pad.buttons.map((b) => (b.pressed ? Math.max(b.value, 1) : b.value)), // prettier-ignore
    };

    this.sampler.sample(
      frame,
      dt,
      snapshot,
      config,
      this.bindings,
      this.getAimModulation(),
    );
  }

  public reset(): void {
    this.sampler.reset();
  }
}
