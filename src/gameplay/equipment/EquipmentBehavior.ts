import type { Camera, Quaternion, Vector3 } from "three";
import type { RapierRigidBody } from "@react-three/rapier";
import type { EquipmentKind } from "./equipment";
import type { HeldAim } from "./HeldAim";

/** Loose props stay dynamic in the shared world and have no equipment wire ID.
 * A new handle per pickup keeps queued releases tied to that specific hold. */
export interface HeldProp {
  id: number;
  drop(): void;
  launch(direction: Vector3, charge: number | null): void;
}

interface HoldContext {
  camera: Camera;
  /** Actual sight line, including drag and any residual kick. */
  direction: Vector3;
  /** Presentation-only time since the last fixed step. */
  secondsAhead?: number;
  delta: number;
  moving: boolean;
  moveX: number;
  charging: boolean;
  chargeSeconds: number;
  bodyY: number;
  relativeRotation: Quaternion;
}
interface ReleaseContext {
  camera: Camera;
  id: number;
  body: RapierRigidBody;
  direction: Vector3;
  chargeRatio: number;
  groundPosition: [number, number];
}
export interface UseContext {
  camera: Camera;
  id: number;
  /** Requested direction on the input timeline, before handling. */
  direction: Vector3;
  handling: HeldAim;
  targetIndex: number;
  autoAim: boolean;
  manualAim: boolean;
  sprinting: boolean;
  tick: number;
  /** On the same monotonic millisecond clock as input events. */
  deadlineMs: number;
  /** One fixed step for the first call, zero for further actions on this tick. */
  delta: number;
  firing: boolean;
  firePressed: boolean;
  reloadPressed: boolean;
  secondaryPressed: boolean;
  /** Resolve an action's instantaneous pose with the same clearance as the grip. */
  constrain: (position: Vector3, rotation: Quaternion) => void;
  release: (velocity: Vector3) => void;
}
interface HeldBehavior {
  /** Tool state (for example ammunition) survives pickup/drop; projectile shot state does not. */
  preserveStateOnTransfer?: boolean;
  aimTargetKind?: string;
  /** Optical magnification requested while manually aiming this item. */
  aimMagnification?: (heldId: number) => number;
  /** Final simulated grip, after collision and pickup. Never a display preview. */
  heldStep?(camera: Camera, position: Vector3, rotation: Quaternion): void;
  /** Return the corrected eye ray if the grip itself deflects the bore. */
  hold: (
    context: HoldContext,
    position: Vector3,
    rotation: Quaternion,
  ) => Vector3 | void;
}
/** A held item is either a continuous tool or a charge-and-release projectile. */
export type EquipmentBehavior = HeldBehavior &
  (
    | {
        use: (context: UseContext) => void;
        throwSettings?: never;
        onThrow?: never;
      }
    | {
        use?: never;
        throwSettings: () => {
          minThrowSpeed: number;
          maxThrowSpeed: number;
          throwArcDeg: number;
          throwSpinMult: number;
        };
        onThrow: (context: ReleaseContext) => void;
      }
  );
export type EquipmentBehaviors = Record<EquipmentKind, EquipmentBehavior>;
