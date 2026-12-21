import { Vector3 } from "three";
import { GRAVITY } from "@/constants/physics";
import { RANGE } from "@/constants/range";
import type { WeaponId } from "@/gameplay/equipment/weapons";
import type { ImpactSurface } from "@/gameplay/impacts/impactSurface";

// Cover even a diagonal from the entrance to the far corner of the range.
export const MAX_DISTANCE = Math.ceil(
  Math.hypot(RANGE.entrance - RANGE.back, 2 * RANGE.halfWidth, RANGE.ceiling),
);
export type Contact = {
  surface?: ImpactSurface;
  prop?: number;
  face?: number;
  // Flight and ejection stay in world space when a struck prop rotates.
  incoming?: [number, number, number];
  worldNormal?: [number, number, number];
  // A visible slat or rib can project in front of its backing collider.
  trimPoint?: [number, number, number];
  // Fixed surfaces use the world hit point. A prop carries its own
  // local point and normal so delayed packets still mark the right spot.
  normal?: [number, number, number];
  localPoint?: [number, number, number];
};
export type Cast = (
  from: Vector3,
  direction: Vector3,
  limit: number,
  contact?: Contact,
) => number | undefined;

export interface Bullet {
  id: string;
  weapon: WeaponId;
  trialId?: string;
  scoring: boolean;
  origin: Vector3;
  velocity: Vector3;
  time: number;
  age: number;
}

// Both swept collision and presentation sample the same gravity arc. The
// launch velocity is immutable, even when the lock or camera moves later.
export function flightPosition(
  origin: Vector3,
  velocity: Vector3,
  age: number,
  out: Vector3,
) {
  out.copy(origin).addScaledVector(velocity, age);
  out.y += 0.5 * GRAVITY * age * age;
  return out;
}
