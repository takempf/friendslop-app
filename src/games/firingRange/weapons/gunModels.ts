import { Vector3 } from "three";
import { dragon, raven, drahov, kestrel } from "@/assets/models/sceneModels";
import type { AutomaticParts } from "./automaticRig";
import { settle, tap } from "@/gameplay/equipment/poseMotion";
import { cmpParts } from "./cmp";
import type { WeaponId } from "@/gameplay/equipment/weapons";

export const boreY = 0.016;
export const hammerPivot: [number, number, number] = [0, -0.0009, 0.06922];
export const ejectionTime = 0.016;
const stroke = 0.038;

// Reach the rear stop within one 60 Hz frame, dwell briefly and spring
// forward before the next trigger press can fire.
export function slideTravel(age: number) {
  if (age <= 0 || age >= 0.117) return 0;
  if (age < ejectionTime) return stroke * settle(age, 0, ejectionTime);
  // Accelerate into battery. The small rebound stays inside the slide rails.
  return (
    stroke * settle(0.094 - age, 0, 0.071) +
    0.00054 * tap(age, 0.094, 0.101, 0.117)
  );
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
  const kit = weapon === "kestrel" ? kestrel : pistol ? raven : drahov;
  const body = automatic?.body ?? kit.Body;
  const distant = automatic?.distant ?? kit.Distant;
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
  } else if (weapon === "kestrel") {
    // The closed drum is the widest part.
    bounds.max.x = 0.02231;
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
