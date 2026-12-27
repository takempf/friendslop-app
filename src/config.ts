import {
  GRAPHICS_DEFAULTS,
  graphicsKey,
  normalizeGraphics,
  loadGraphics,
  type GraphicsSettings,
} from "./engine/rendering/settings";
// Mutable singleton read by game components every frame / throw.
// Writes go through updateConfig; no React state needed on the read side.

export const DUALSENSE_GYRO_MODES = ["aiming", "always", "disabled"] as const;
export type DualSenseGyroMode = (typeof DUALSENSE_GYRO_MODES)[number];

type GameConfig = GraphicsSettings & {
  minThrowSpeed: number;
  maxThrowSpeed: number;
  throwArcDeg: number;
  throwSpinMult: number;
  backboardRestitution: number;
  rimRestitution: number;
  funnelStrength: number;
  /** Disable strafe lean and sprint FOV changes across all devices. */
  reduceCameraMotion: boolean;
  autoAimMouse: boolean;
  autoAimGamepad: boolean;
  autoAimTouch: boolean;
  /** Gamepad support enabled */
  gamepadEnabled: boolean;
  /** Gamepad look sensitivity (radians per second at full deflection) */
  gamepadLookSensitivity: number;
  /** Gamepad look response curve exponent (1.0 = linear, 1.6 = standard, 2.2 = fine) */
  gamepadLookCurve: number;
  /** Gamepad analog stick deadzone (0.01 to 0.5) */
  gamepadDeadzone: number;
  /** Gamepad vertical pitch inversion */
  gamepadInvertY: boolean;
  /**
   * Whether to claim a paired DualSense over WebHID on load. Turning this off is
   * the escape hatch back to the plain Gamepad API, and it has to persist —
   * otherwise the next reload re-claims the device.
   */
  dualsenseHidEnabled: boolean;
  /** DualSense gyro mode: aiming (active while L2 is held), always, or disabled */
  dualsenseGyroMode: DualSenseGyroMode;
  /** DualSense gyro sensitivity multiplier */
  dualsenseGyroSensitivity: number;
  /** DualSense gyro vertical pitch inversion */
  dualsenseGyroInvertY: boolean;
  /** Draw the active assist circle(s) on the HUD */
  showAimAssistCircle: boolean;
  /** Auto aim circle diameter as a fraction of the viewport's shorter side */
  aimAssistDiameter: number;
  /** Circle diameter for grabbable targets, as a fraction of viewport height */
  aimAssistGrabDiameter: number;
  /** Damping lambda for the reticle circle */
  aimAssistSmoothing: number;
  /** Look-rate friction / slowdown on target lock (0 = none, 1 = full stop) */
  aimAssistSlowdown: number;
  /** Scale factor applied to throw assist for mouse/keyboard players (0 = off, 1 = full) */
  aimAssistMouseScale: number;
  /** Yaw (lateral) throw correction strength (0 = off, 1 = direct to target) */
  aimAssistStrength: number;
  /** Pitch (vertical) throw correction strength (0 = off, 1 = direct to target) */
  aimAssistPitchStrength: number;
  /** Label candidates with rank/score and occlusion status */
  showTargetDebug: boolean;
};

// ── LocalStorage keys ────────────────────────────────────────────────────────
const LS = {
  reduceCameraMotion: "friendslop_controls_reduceCameraMotion",
  autoAimMouse: "friendslop_controls_autoAimMouse",
  autoAimGamepad: "friendslop_controls_autoAimGamepad",
  autoAimTouch: "friendslop_controls_autoAimTouch",
  gamepadEnabled: "friendslop_controls_gamepadEnabled",
  gamepadLookSensitivity: "friendslop_controls_gamepadLookSensitivity",
  gamepadLookCurve: "friendslop_controls_gamepadLookCurve",
  gamepadDeadzone: "friendslop_controls_gamepadDeadzone",
  gamepadInvertY: "friendslop_controls_gamepadInvertY",
  dualsenseHidEnabled: "friendslop_controls_dualsenseHidEnabled",
  dualsenseGyroMode: "friendslop_controls_dualsenseGyroMode",
  dualsenseGyroSensitivity: "friendslop_controls_dualsenseGyroSensitivity",
  dualsenseGyroInvertY: "friendslop_controls_dualsenseGyroInvertY",
  showAimAssistCircle: "friendslop_aim_showAimAssistCircle",
  aimAssistDiameter: "friendslop_aim_aimAssistDiameter",
  aimAssistGrabDiameter: "friendslop_aim_aimAssistGrabDiameter",
  aimAssistSmoothing: "friendslop_aim_aimAssistSmoothing",
  aimAssistSlowdown: "friendslop_aim_aimAssistSlowdown",
  aimAssistMouseScale: "friendslop_aim_aimAssistMouseScale",
  aimAssistStrength: "friendslop_aim_aimAssistStrength",
  aimAssistPitchStrength: "friendslop_aim_aimAssistPitchStrength",
  showTargetDebug: "friendslop_aim_showTargetDebug",
} as const;

function lsBool(key: string, fallback: boolean): boolean {
  if (typeof localStorage === "undefined") return fallback;
  const v = localStorage.getItem(key);
  return v === null ? fallback : v === "true";
}

function lsNum(key: string, fallback: number): number {
  if (typeof localStorage === "undefined") return fallback;
  const v = localStorage.getItem(key);
  return v === null ? fallback : Number(v);
}

/** Reads a string union, falling back when the stored value is not a member. */
function lsEnum<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof localStorage === "undefined") return fallback;
  const v = localStorage.getItem(key);
  return allowed.includes(v as T) ? (v as T) : fallback;
}

export const gameConfig: GameConfig = {
  ...loadGraphics(
    typeof localStorage === "undefined" ? undefined : localStorage,
  ),
  minThrowSpeed: 4.5, // m/s
  maxThrowSpeed: 15.0, // m/s
  throwArcDeg: 30, // degrees of upward arc bias added to throw
  throwSpinMult: 9, // angular velocity = speed × this
  backboardRestitution: 0.25,
  rimRestitution: 0.225,
  funnelStrength: 0.12, // fraction of lost speed redirected by the net's tension
  reduceCameraMotion: lsBool(LS.reduceCameraMotion, false),
  autoAimMouse: lsBool(LS.autoAimMouse, false),
  autoAimGamepad: lsBool(LS.autoAimGamepad, true),
  autoAimTouch: lsBool(LS.autoAimTouch, true),
  gamepadEnabled: lsBool(LS.gamepadEnabled, true),
  gamepadLookSensitivity: lsNum(LS.gamepadLookSensitivity, 2.5),
  gamepadLookCurve: lsNum(LS.gamepadLookCurve, 1.6),
  gamepadDeadzone: lsNum(LS.gamepadDeadzone, 0.15),
  gamepadInvertY: lsBool(LS.gamepadInvertY, false),
  dualsenseHidEnabled: lsBool(LS.dualsenseHidEnabled, true),
  dualsenseGyroMode: lsEnum(
    LS.dualsenseGyroMode,
    DUALSENSE_GYRO_MODES,
    "aiming",
  ),
  dualsenseGyroSensitivity: lsNum(LS.dualsenseGyroSensitivity, 0.9),
  dualsenseGyroInvertY: lsBool(LS.dualsenseGyroInvertY, false),
  showAimAssistCircle: lsBool(LS.showAimAssistCircle, false),
  aimAssistDiameter: lsNum(LS.aimAssistDiameter, 0.2),
  aimAssistGrabDiameter: lsNum(LS.aimAssistGrabDiameter, 1.0),
  aimAssistSmoothing: lsNum(LS.aimAssistSmoothing, 6),
  aimAssistSlowdown: lsNum(LS.aimAssistSlowdown, 0.45),
  aimAssistMouseScale: lsNum(LS.aimAssistMouseScale, 1),
  aimAssistStrength: lsNum(LS.aimAssistStrength, 0.5),
  aimAssistPitchStrength: lsNum(LS.aimAssistPitchStrength, 0.2),
  showTargetDebug: lsBool(LS.showTargetDebug, false),
};

// Simple event system for reactivity
type Listener = () => void;
const listeners = new Set<Listener>();

export const subscribeToConfig = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const updateConfig = <K extends keyof GameConfig>(
  key: K,
  value: GameConfig[K],
) => {
  if (Object.hasOwn(GRAPHICS_DEFAULTS, key)) {
    updateGraphics({ [key]: value });
    return;
  }
  gameConfig[key] = value;
  // Persist settings
  if (typeof localStorage !== "undefined" && key in LS) {
    localStorage.setItem(LS[key as keyof typeof LS], String(value));
  }
  listeners.forEach((l) => l());
};

// One notification per edit, including presets. Persist the complete graphics
// snapshot on first write so migrated options cannot resurface after reload.
export function updateGraphics(patch: Partial<GraphicsSettings>) {
  const settings = normalizeGraphics({ ...gameConfig, ...patch });
  if (typeof localStorage !== "undefined") {
    try {
      const initialize =
        localStorage.getItem(graphicsKey("resolutionMode")) === null;
      for (const key of Object.keys(settings) as (keyof GraphicsSettings)[]) {
        if (
          initialize ||
          gameConfig[key] !== settings[key] ||
          Object.hasOwn(patch, key)
        ) {
          localStorage.setItem(graphicsKey(key), String(settings[key]));
        }
      }
    } catch {
      // A full storage quota should not block the current session.
    }
  }
  applySessionGraphics(settings);
}

// An isolated benchmark tab can use a snapshot without persisting it.
export function applySessionGraphics(settings: GraphicsSettings) {
  Object.assign(gameConfig, settings);
  listeners.forEach((l) => l());
}
