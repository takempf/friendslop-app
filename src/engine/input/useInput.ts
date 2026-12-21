import { useState, useEffect } from "react";
import { touchSource } from "./sources/TouchSource";
import { keyboard, pad } from "./preferences";
import { InputManager } from "./InputManager";
import { KeyboardMouseSource } from "./sources/KeyboardMouseSource";
import { GamepadSource } from "./sources/GamepadSource";
import { dualSenseHidSource } from "./dualsenseSource";
import type { ActiveDevice } from "./actions";

import { aimModulation } from "./aimModulation";
import { aimState } from "@/engine/targeting/aimState";
import { resolveSlowdown } from "@/engine/targeting/assistPolicy";
import { gameConfig } from "@/config";
import { metrics } from "@/gameplay/metrics";

// Composition root: This is the ONLY place where input and targeting meet.
// GamepadSource queries the aim assist layer's slowdown via this injected accessor,
// which resolves the targeting layer's policy into the input layer's value type.
const getAimModulation = (): typeof aimModulation => {
  aimModulation.slowdown = gameConfig.autoAimGamepad
    ? resolveSlowdown(aimState, gameConfig)
    : 0;
  return aimModulation;
};

const gamepadSource = new GamepadSource({
  getAimModulation,
  bindings: pad,
  getIsHidClaimActive: () => dualSenseHidSource.ownsDevice(),
});

dualSenseHidSource.setAimModulationAccessor(getAimModulation);
dualSenseHidSource.setGamepadApiActiveAccessor(() =>
  gamepadSource.hasActivePad(),
);

export const inputManager: InputManager = new InputManager([
  new KeyboardMouseSource({
    bindings: keyboard,
    observeMouse: (event, accepted) =>
      metrics.trace?.mouse(event, accepted, performance.now()),
  }),
  touchSource,
  gamepadSource,
  dualSenseHidSource,
]);

/** The game root owns the single connection, including Strict Mode teardown. */
export function useInput(): InputManager {
  return inputManager;
}

export function useActiveDevice(): ActiveDevice {
  const [device, setDevice] = useState<ActiveDevice>(() =>
    inputManager.getActiveDevice(),
  );

  useEffect(() => {
    return inputManager.subscribeActiveDevice((newDevice: ActiveDevice) => {
      setDevice(newDevice);
    });
  }, []);

  return device;
}
