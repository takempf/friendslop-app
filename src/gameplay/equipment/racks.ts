import type Rapier from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { EQUIPMENT, LAB_GUNS } from "./equipment";

// A slot has the ID of its original occupant. Lab resets only manage lab stock.
const lab = new Set(LAB_GUNS.map((gun) => gun.id));
const slots = Object.values(EQUIPMENT);
export function fitsRack(id: number, slot: number) {
  const item = EQUIPMENT[id],
    seat = EQUIPMENT[slot];
  if (item?.automatic || seat?.automatic) return id === slot;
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
const orientation = new Quaternion();
const center = new Vector3();

/** Check loose objects as well as reserved slots. The seat itself is fixed. */
export function rackClear(
  rapier: typeof Rapier,
  world: Rapier.World,
  body: Rapier.RigidBody,
  slot: number,
) {
  const shape = body.collider(0);
  const { spawn, rackRotation } = EQUIPMENT[slot];
  center.copy(shape.translationWrtParent()!).applyQuaternion(rackRotation);
  center.x += spawn[0];
  center.y += spawn[1];
  center.z += spawn[2];
  orientation.copy(shape.rotationWrtParent()!).premultiply(rackRotation);
  return !world.intersectionWithShape(
    center,
    orientation,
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
  const {
    spawn: [x, y, z],
    rackRotation,
  } = EQUIPMENT[slot];
  body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
  body.setLinvel(zero, true);
  body.setAngvel(zero, true);
  body.setTranslation({ x, y, z }, true);
  body.setNextKinematicTranslation({ x, y, z });
  body.setRotation(rackRotation, true);
  body.setNextKinematicRotation(rackRotation);
  body.collider(0)?.setCollisionGroups(BALL_COLLISION_GROUPS);
  if (EQUIPMENT[id].automatic) body.setEnabled(false);
  occupied[id] = slot;
}
