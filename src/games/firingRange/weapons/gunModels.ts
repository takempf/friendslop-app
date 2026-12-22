import { Vector3 } from "three";
import { dragon, raven, drahov } from "@/assets/models/sceneModels";
import type { AutomaticParts } from "./automaticRig";
import { cmpParts } from "./cmp";
import type { WeaponId } from "@/gameplay/equipment/weapons";

export const boreY = 0.016;
export const hammerPivot: [number, number, number] = [0, -0.0009, 0.06922];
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
  // Ease the solid paddle into the saddle as the raked heel passes it.
  const offset = 0.00635;
  const progress = (travel / stroke) * (Math.PI / 2);
  return (
    Math.atan2(travel, offset) + Math.atan2(offset, stroke) * Math.sin(progress)
  );
}

export function gunModel(weapon: WeaponId) {
  let automatic: AutomaticParts | undefined;
  if (weapon === "cmp150") automatic = cmpParts();
  if (weapon === "dragon")
    automatic = {
      weapon,
      body: dragon.Body,
      magazine: dragon.Magazine,
      bolt: dragon.Bolt,
      trigger: dragon.Trigger,
      triggerPivot: [0, -0.025, -0.022],
      distant: dragon.Distant,
    };
  const pistol = weapon === "falcon9";
  const body = automatic?.body ?? (pistol ? raven.Body : drahov.Body);
  const distant =
    automatic?.distant ?? (pistol ? raven.Distant : drahov.Distant);
  const moving = pistol ? raven.Slide : undefined;
  const spur = pistol ? raven.Hammer : undefined;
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
  if (automatic) {
    // Only the protruding handle and magazine extend the resting envelope.
    for (const part of [automatic.bolt, automatic.magazine]) {
      part.computeBoundingBox();
      bounds.union(part.boundingBox!);
    }
    // Centre the collider on the grip despite the offset handle.
    bounds.max.x = Math.max(bounds.max.x, -bounds.min.x);
    bounds.min.x = -bounds.max.x;
  } else {
    // Decorative grip inlays do not change the pickup width.
    bounds.max.x = pistol ? 0.02 : 0.03;
    bounds.min.x = -bounds.max.x;
  }
  const center = bounds.getCenter(new Vector3()).toArray();
  const halfSize = bounds.getSize(new Vector3()).multiplyScalar(0.5).toArray();
  return {
    body,
    distant,
    automatic,
    slide: moving,
    hammer: spur,
    center,
    halfSize,
  };
}
