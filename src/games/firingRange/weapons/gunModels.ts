import { Vector3 } from "three";
import { loadModel } from "@/engine/rendering/loadModel";
import falconUrl from "@/assets/models/weapons/Falcon.glb?url";
import dragonUrl from "@/assets/models/weapons/Dragon.glb?url";
import { cmpParts } from "./cmp";
import type { WeaponId } from "@/gameplay/equipment/weapons";

const [falcon, dragon] = await Promise.all([
  loadModel(falconUrl, "Body", "Slide", "Hammer", "Distant"),
  loadModel(dragonUrl, "Body", "Distant"),
]);

export const boreY = 0.016;
export const hammerPivot: [number, number, number] = [0, -0.006, 0.0686];
export const ejectionTime = 0.016;
const stroke = 0.038;

// Reach the rear stop within one 60 Hz frame, dwell briefly and spring
// forward before the next trigger press can fire.
export function slideTravel(age: number) {
  if (age <= 0 || age >= 0.105) return 0;
  if (age < ejectionTime) return stroke * (1 - (1 - age / ejectionTime) ** 2);
  const progress = Math.max(0, (age - 0.026) / 0.079);
  return stroke * 0.5 * (1 + Math.cos(progress * Math.PI));
}

// The slide drives the hammer back over the tail of the grip, then
// releases it as it closes. Sample the same shot clock at any refresh rate.
export function hammerAngle(travel: number) {
  return Math.atan2(travel, 0.009) + 0.2 * (travel / stroke);
}

export function gunModel(weapon: WeaponId) {
  const machinePistol = weapon === "cmp150" ? cmpParts() : undefined;
  const pistol = weapon === "falcon9";
  const body = machinePistol?.body ?? (pistol ? falcon.Body : dragon.Body);
  const distant = pistol
    ? falcon.Distant
    : weapon === "dragon"
      ? dragon.Distant
      : undefined;
  const moving = pistol ? falcon.Slide : undefined;
  const spur = pistol ? falcon.Hammer : undefined;
  body.computeBoundingBox();
  const bounds = body.boundingBox!.clone();
  if (moving) {
    moving.computeBoundingBox();
    bounds.union(moving.boundingBox!);
  }
  if (spur) {
    spur.computeBoundingBox();
    bounds.union(
      spur.boundingBox!.clone().translate(new Vector3(...hammerPivot)),
    );
  }
  if (machinePistol) {
    // Only the protruding handle and magazine extend the resting envelope.
    for (const part of [machinePistol.bolt, machinePistol.magazine]) {
      part.computeBoundingBox();
      bounds.union(part.boundingBox!);
    }
    // The charging handle only extends on the left. Keep the simplified
    // collider centred on the grip as the prop rolls onto either side.
    bounds.max.x = Math.max(bounds.max.x, -bounds.min.x);
    bounds.min.x = -bounds.max.x;
  }
  // Decorative grip inlays do not change the width of the pickup collider.
  if (!machinePistol) {
    bounds.max.x = pistol ? 0.02 : 0.027;
    bounds.min.x = -bounds.max.x;
  }
  const center = bounds.getCenter(new Vector3()).toArray();
  const halfSize = bounds.getSize(new Vector3()).multiplyScalar(0.5).toArray();
  return {
    body,
    distant,
    machinePistol,
    slide: moving,
    hammer: spur,
    center,
    halfSize,
  };
}
