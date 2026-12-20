import { Quaternion } from "three";
import { LAB_STANDS, RANGE_STANDS } from "@/constants/weaponStands";
import {
  BALL_MASS,
  BALL_RADIUS,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import { WEAPONS, type WeaponId } from "@/games/firingRange/weapons";
import type { Handling } from "./HeldAim";

export type EquipmentKind = "basketball" | "gun";
export interface EquipmentDefinition {
  id: number;
  kind: EquipmentKind;
  spawn: [number, number, number];
  rackRotation: Quaternion;
  variant?: WeaponId;
  handling: Handling;
}

const balls: EquipmentDefinition[] = RACK_SLOT_POSITIONS.map((spawn, id) => ({
  id,
  kind: "basketball",
  rackRotation: new Quaternion(),
  handling: { massKg: BALL_MASS, lengthM: BALL_RADIUS * 2 },
  spawn,
}));

// IDs 8–15 and 22 are retired. Never shift a live network identity into an old slot.
const FIRST_GUN_ID = 16;
const heights = [1.06, 1.141, 1.105];
// Centre each silhouette on its light table with the barrel to the viewer's right.
function gun(
  id: number,
  variant: WeaponId,
  x: number,
  y: number,
  z: number,
  side: boolean,
): EquipmentDefinition {
  const handling = WEAPONS[variant];
  const offset = handling.muzzleZ + handling.lengthM / 2;
  return {
    id,
    kind: "gun",
    variant,
    handling,
    spawn: side ? [x, y, z - offset] : [x + offset, y, z],
    rackRotation: side
      ? new Quaternion()
      : new Quaternion(0, -Math.SQRT1_2, 0, Math.SQRT1_2),
  };
}
const rangeGuns = RANGE_STANDS.flatMap(({ weapon, x, z, side }, i) =>
  [0, 1].map((copy) =>
    gun(
      FIRST_GUN_ID + i * 2 + copy,
      weapon,
      x + (copy - 0.5),
      heights[i],
      z,
      side,
    ),
  ),
);
export const LAB_GUNS = LAB_STANDS.map(({ weapon, x, z, side }, i) =>
  gun(23 + i, weapon, x, heights[i], z, side),
);
export const GUNS = [...rangeGuns, ...LAB_GUNS];

const definitions = [...balls, ...GUNS];
export const EQUIPMENT: Record<number, EquipmentDefinition> =
  Object.fromEntries(definitions.map((item) => [item.id, item]));
export const EQUIPMENT_CAPACITY =
  Math.max(...definitions.map((item) => item.id)) + 1;
