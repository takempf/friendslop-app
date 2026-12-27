import type * as THREE from "three";

/**
 * Provider kinds, shared so consumers never compare against a bare string literal —
 * renaming a provider's kind should be a compile-time change, not a silent behavior loss.
 * `kind` stays typed as `string` on the interfaces below so tests can register
 * providers of their own invented kinds.
 */
export const TARGET_KINDS = {
  equipment: "equipment",
  prop: "prop",
  worldAction: "world-action",
  rack: "rack",
  hoop: "hoop",
  shootingTarget: "shooting-target",
  resetButton: "resetButton",
} as const;

/** One thing the player could be aiming at, this frame. */
export interface TargetCandidate {
  /** Stable identity across frames — required for hysteresis. e.g. "ball:3", "hoop", "button:reset". */
  id: string;
  /** Provider that emitted it, so consumers can filter by kind. */
  kind: string;
  /** World-space point the reticle should converge on (ball geometry center, rim center, …). */
  point: THREE.Vector3;
  /** Provider-local numeric handle (e.g. ball index), so consumers need not parse `id`. */
  index?: number;
  /** Optional per-candidate priority bump applied before ranking. */
  weight?: number;
  /** First hit by the center dot in metres, -1 for a miss. Omit for point targets. */
  centerHitDistance?: number;
}

export interface TargetingContext {
  camera: THREE.Camera;
  aspect: number;
  isHoldingEquipment: boolean;
  heldEquipmentKind?: string;
  /** Only affects shots and throws. Interaction providers stay available. */
  autoAim?: boolean;
  /** Camera/eye world position, resolved once per frame and shared by every stage. */
  cameraPosition: THREE.Vector3;
  /** Whether the user is holding the manual aim trigger/button (L2 / aim). */
  isManualAiming?: boolean;
  /** A direct surface hit takes precedence over nearby assisted targets. */
  overScreen?: boolean;
  /** Height-relative normalized manual aim offset X (-0.5..0.5). */
  manualAimX?: number;
  /** Height-relative normalized manual aim offset Y (-0.5..0.5). */
  manualAimY?: number;
}

export interface TargetProvider {
  readonly kind: string;
  /** Assist circle diameter for this provider's candidates, as a fraction of
   *  viewport height. When omitted, uses the auto aim circle, sized by
   *  `gameConfig.aimAssistDiameter` from the viewport's shorter side. */
  readonly assistDiameter?: number;
  /** Whether this provider contributes candidates at all this frame. */
  isActive(ctx: TargetingContext): boolean;
  /** Push candidates into `out`. All providers share the same read-only center ray. */
  collect(ctx: TargetingContext, out: TargetCandidate[], ray: THREE.Ray): void;
}

export interface AimState {
  /** Reticle circle position, height-relative normalized, smoothed. */
  screenX: number;
  screenY: number;
  /** The current locked target, or null. */
  targetId: string | null;
  targetKind: string | null;
  /** Provider-local handle of the locked target, or -1. */
  targetIndex: number;
  /** World point of the current target — what gameplay aims at. */
  targetPoint: THREE.Vector3 | null;
  /** 0..1 — how converged the circle is on the target. Drives HUD emphasis. */
  lock: number;
  /** True when player is in manual aiming mode (holding L2 / aim). */
  isManualAiming: boolean;
}

export interface TargetingConfig {
  aimAssistDiameter: number;
  aimAssistGrabDiameter?: number;
  aimAssistSmoothing: number;
  aimAssistSlowdown: number;
  aimAssistMouseScale: number;
  aimAssistStrength: number;
  aimAssistPitchStrength: number;
  showAimAssistCircle: boolean;
  showTargetDebug: boolean;
  tiebreakEpsilon?: number;
  releaseRadiusMult?: number;
}

export interface ProjectedScreenPoint {
  x: number;
  y: number;
  behind: boolean;
}

export interface ScoredCandidate {
  candidate: TargetCandidate;
  screenX: number;
  screenY: number;
  score: number;
  worldDistance: number;
  /** Considered but rejected for line-of-sight — retained so the debug HUD can show it. */
  occluded: boolean;
}
