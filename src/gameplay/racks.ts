import type Rapier from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { EQUIPMENT, LAB_GUNS } from "./equipment";

// A slot has the ID of its original occupant. Lab resets only manage lab stock.
const lab = new Set(LAB_GUNS.map((gun) => gun.id));
const slots = Object.values(EQUIPMENT);
export function fitsRack(id: number, slot: number) {
  const item = EQUIPMENT[id],
    seat = EQUIPMENT[slot];
  return (
    !!item &&
    !!seat &&
    item.kind === seat.kind &&
    item.variant === seat.variant &&
    lab.has(id) === lab.has(slot)
  );
}

export function freeSlot(id: number, occupied: number[]) {
  if (!occupied.includes(id)) return id;
  return slots.find(
    ({ id: slot }) => fitsRack(id, slot) && !occupied.includes(slot),
  )?.id;
}

const zero = { x: 0, y: 0, z: 0 };
const upright = { ...zero, w: 1 };
const center = new Vector3();

/** Check loose objects as well as reserved slots. The seat itself is fixed. */
export function rackClear(
  rapier: typeof Rapier,
  world: Rapier.World,
  body: Rapier.RigidBody,
  slot: number,
) {
  const shape = body.collider(0);
  center.fromArray(EQUIPMENT[slot].spawn).add(shape.translationWrtParent()!);
  return !world.intersectionWithShape(
    center,
    shape.rotationWrtParent()!,
    shape.shape,
    rapier.QueryFilterFlags.EXCLUDE_FIXED |
      rapier.QueryFilterFlags.EXCLUDE_SENSORS,
    undefined,
    undefined,
    body,
  );
}

/** Set both poses so the next step cannot restore the grip or impart a velocity. */
export function placeOnRack(
  rapier: typeof Rapier,
  body: Rapier.RigidBody,
  occupied: number[],
  id: number,
  slot: number,
) {
  const [x, y, z] = EQUIPMENT[slot].spawn;
  body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
  body.setLinvel(zero, true);
  body.setAngvel(zero, true);
  body.setTranslation({ x, y, z }, true);
  body.setNextKinematicTranslation({ x, y, z });
  body.setRotation(upright, true);
  body.setNextKinematicRotation(upright);
  body.collider(0)?.setCollisionGroups(BALL_COLLISION_GROUPS);
  occupied[id] = slot;
}
