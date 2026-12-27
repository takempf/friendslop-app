import { ownerAge } from "@/engine/networking/motion";
import type { ISharedWorld } from "@/engine/networking/ISharedWorld";

export const PLATE_SCOPE = "summit-ceramic:v1";
export const REPAIR_SECONDS = 12;
/** Metres from the centre, in the plane of the ceramic face. */
export type Contact = {
  x: number;
  y: number;
  /** World-space flight direction and impulse of the round at contact. */
  incoming?: [number, number, number];
  impulse?: number;
};
export type Fracture = { owner: number; time: number; contact?: Contact };

// A document can arrive before the first clock exchange. Reject implausible
// timestamps and re-evaluate with the latest offset as it becomes available.
export function fractureAge(
  world: ISharedWorld,
  hit: Fracture | undefined,
  now: number,
  myId: number,
) {
  if (!hit || !Number.isSafeInteger(hit.owner)) return Infinity;
  return ownerAge(
    now,
    hit.time,
    hit.owner === myId ? 0 : world.offsetMs(hit.owner),
  );
}
