import type { Vector3Like } from "three";
import type { ISharedWorld } from "@/engine/networking/ISharedWorld";
import { RANGE } from "@/constants/range";
import type { Point, Room } from "./layout";

export const PLATE_SCOPE = "summit-ceramic:v1";
export const PLATE_SIZE = 0.68;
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
export type Plate = { id: number; face: Point };

// Positions mark the front of the permanent backplate. The ceramic skin
// is sacrificial, leaving the mount and its collision response intact.
export const plates: readonly Plate[] = [
  // IDs 0 and 1 belonged to the retired court plates. Keep network IDs stable.
  ...[1, -1].map((s, i): Plate => ({
    id: 2 + i,
    face: [RANGE.x + (s * RANGE.laneWidth) / 2, 1.68, RANGE.firingLine - 2.25],
  })),
  ...[1, -1].map((s, i): Plate => ({
    id: 4 + i,
    face: [RANGE.x + (s * RANGE.laneWidth) / 2, 3.48, RANGE.firingLine - 11.45],
  })),
];

export function mountPlates(room: Room) {
  for (const plate of plates) {
    const [x, y, z] = plate.face;
    const center: Point = [x, y, z - 0.09];
    const radius = PLATE_SIZE / 2;
    room.taper("steel", [x, y, z - 0.18], [x, y, z], radius, radius, 48);
    room.taper(
      "rubber",
      [x, y, z],
      [x, y, z + 0.01],
      radius * 0.9,
      radius * 0.9,
      48,
    );
    room.colliders.push({
      center,
      size: [PLATE_SIZE, PLATE_SIZE, 0.18],
      restitution: 0.5,
      plate,
    });
    // Suspend the high pair so the far lane stays clear through a full sweep.
    const anchor = y > 3 ? RANGE.ceiling : 0;
    const direction = Math.sign(y - anchor);
    room.solid(
      "steel",
      [x, (anchor + y) / 2, z - 0.095],
      [0.14, Math.abs(anchor - y), 0.16],
    );
    room.solid(
      "rubber",
      [x, anchor + direction * 0.095, z - 0.095],
      [0.62, 0.19, 0.63],
    );
    room.trim(
      "orange",
      [x, anchor + direction * 0.21, z - 0.095],
      [0.34, 0.06, 0.35],
    );
    room.trim(
      "aluminum",
      [x, y - direction * 0.46, z - 0.012],
      [0.18, 0.22, 0.04],
    );
  }
}

// A document can arrive before the first clock exchange. Reject implausible
// timestamps and re-evaluate with the latest offset as it becomes available.
export function fractureAge(
  world: ISharedWorld,
  hit: Fracture | undefined,
  now: number,
) {
  if (!hit || !Number.isSafeInteger(hit.owner) || !Number.isFinite(hit.time))
    return Infinity;
  const age = now - hit.time - world.offsetMs(hit.owner) / 1000;
  return age < -0.25 ? Infinity : Math.max(0, age);
}

export function breakPlate(
  world: ISharedWorld,
  id: number,
  owner: number,
  now: number,
  contact?: Contact,
) {
  const hit = world.records<Fracture>(PLATE_SCOPE).get(id);
  if (fractureAge(world, hit, now) < REPAIR_SECONDS) return;
  world.setRecord(PLATE_SCOPE, id, {
    owner,
    time: now,
    ...(contact && { contact }),
  });
}

/** Called only by the owner of a collision or shot. Distance is measured
 * to the circular face, so a miss cannot break a panel through its backing. */
export function strikePlates(
  world: ISharedWorld | null,
  owner: number,
  point: Vector3Like,
  now: number,
  radius = 0,
  incoming?: Contact["incoming"],
  impulse?: number,
) {
  if (!world || !Number.isFinite(now)) return;
  for (const {
    id,
    face: [x, y, z],
  } of plates) {
    const depth = point.z - z;
    if (depth < -0.015 || depth > radius + 0.015) continue;
    const outside = Math.max(
      0,
      Math.hypot(point.x - x, point.y - y) - PLATE_SIZE / 2,
    );
    if (!(Math.hypot(outside, depth) <= radius + 0.015)) continue;
    breakPlate(
      world,
      id,
      owner,
      now,
      radius
        ? undefined
        : {
            x: point.x - x,
            y: point.y - y,
            ...(incoming && { incoming, impulse }),
          },
    );
  }
}
