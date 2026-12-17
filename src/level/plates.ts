import type { Vector3Like } from "three";
import type { ISharedWorld } from "@/sync/ISharedWorld";
import { RANGE } from "@/constants/range";
import type { Point, Room } from "./layout";

export const PLATE_SCOPE = "summit-ceramic:v1";
export const PLATE_SIZE = 0.68;
export const REPAIR_SECONDS = 12;
export type Fracture = { owner: number; time: number };
export type Plate = { id: number; face: Point };

// Positions mark the front of the permanent backplate. The ceramic skin
// is sacrificial, leaving the mount and its collision response intact.
export const plates: readonly Plate[] = [
  // IDs 0 and 1 belonged to the retired court plates. Keep network IDs stable.
  ...[1, -1].map((s, i): Plate => ({
    id: 2 + i,
    face: [-11.45, 1.68, RANGE.z + (s * RANGE.laneWidth) / 2],
  })),
  ...[1, -1].map((s, i): Plate => ({
    id: 4 + i,
    face: [-19.45, 3.48, RANGE.z + (s * RANGE.laneWidth) / 2],
  })),
];

export function mountPlates(room: Room) {
  for (const plate of plates) {
    const [x, y, z] = plate.face;
    const center: Point = [x - 0.09, y, z];
    const dimensions: Point = [0.18, 0.8, 0.8];
    room.trim("steel", center, dimensions);
    room.colliders.push({ center, size: dimensions, restitution: 0.5, plate });
    for (let i = -3; i <= 3; i++)
      room.trim("rubber", [x + 0.006, y + i * 0.085, z], [0.012, 0.055, 0.6]);
    for (const s of [-1, 1]) {
      room.trim("aluminum", [x + 0.009, y, z + 0.37 * s], [0.037, 0.8, 0.042]);
      room.trim("warm", [x + 0.03, y, z + 0.37 * s], [0.012, 0.22, 0.03]);
    }
    // Suspend the high pair so the far lane stays clear through a full sweep.
    const anchor = y > 3 ? RANGE.ceiling : 0;
    const direction = Math.sign(y - anchor);
    room.solid(
      "steel",
      [x - 0.095, (anchor + y) / 2, z],
      [0.14, Math.abs(anchor - y), 0.16],
    );
    room.solid(
      "rubber",
      [x - 0.095, anchor + direction * 0.095, z],
      [0.62, 0.19, 0.63],
    );
    room.trim(
      "orange",
      [x - 0.095, anchor + direction * 0.21, z],
      [0.34, 0.06, 0.35],
    );
    room.trim(
      "aluminum",
      [x - 0.018, y - direction * 0.51, z],
      [0.04, 0.22, 0.18],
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
) {
  const hit = world.records<Fracture>(PLATE_SCOPE).get(id);
  if (fractureAge(world, hit, now) < REPAIR_SECONDS) return;
  world.setRecord(PLATE_SCOPE, id, { owner, time: now });
}

/** Called only by the owner of a collision or shot. Distance is measured
 * to the square face, so a miss cannot break a panel through its backing. */
export function strikePlates(
  world: ISharedWorld | null,
  owner: number,
  point: Vector3Like,
  now: number,
  radius = 0,
) {
  if (!world || !Number.isFinite(now)) return;
  for (const {
    id,
    face: [x, y, z],
  } of plates) {
    const depth = point.x - x;
    if (depth < -0.015 || depth > radius + 0.015) continue;
    const lateral = point.z - z;
    const u = Math.max(0, Math.abs(lateral) - PLATE_SIZE / 2);
    const v = Math.max(0, Math.abs(point.y - y) - PLATE_SIZE / 2);
    if (!(u * u + v * v + depth * depth <= (radius + 0.015) ** 2)) continue;
    breakPlate(world, id, owner, now);
  }
}
