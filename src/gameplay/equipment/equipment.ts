import { Quaternion } from "three";
import { LAB_STANDS, RANGE_STANDS } from "@/constants/weaponStands";
import {
  BALL_MASS,
  BALL_RADIUS,
  CHALLENGE_BALL_IDS,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import type { Handling } from "./HeldAim";

export type EquipmentKind = "basketball" | "gun";
export interface EquipmentDefinition {
  id: number;
  kind: EquipmentKind;
  spawn: [number, number, number];
  rackRotation: Quaternion;
  variant?: WeaponId;
  handling: Handling;
  /** Issued by a game only. Its home slot is hidden storage, never a pickup. */
  automatic?: boolean;
}

function basketball(
  spawn: EquipmentDefinition["spawn"],
  id: number,
): EquipmentDefinition {
  return {
    id,
    kind: "basketball",
    rackRotation: new Quaternion(),
    handling: { massKg: BALL_MASS, lengthM: BALL_RADIUS * 2 },
    spawn,
  };
}

const balls = RACK_SLOT_POSITIONS.map(basketball);
const challengeBalls: EquipmentDefinition[] = CHALLENGE_BALL_IDS.map((id) => ({
  ...basketball([0, -10, 0], id),
  automatic: true,
}));

// IDs 8–15 and 22 are retired. Never shift a live network identity into an old slot.
const racks = {
  falcon9: { first: 16, lab: 23, height: 1.06, spacing: 1 },
  dragon: { first: 18, lab: 24, height: 1.141, spacing: 1 },
  cmp150: { first: 20, lab: 25, height: 1.105, spacing: 1 },
  kestrel: { first: 29, lab: 31, height: 1.043, spacing: 1 },
  b36: { first: 26, lab: 28, height: 1.072, spacing: 1.28 },
};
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
  const offset =
    handling.muzzleZ + (handling.modelLength ?? handling.lengthM) / 2;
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
const rangeGuns = RANGE_STANDS.flatMap(({ weapon, x, z, side }) =>
  [0, 1].map((copy) =>
    gun(
      racks[weapon].first + copy,
      weapon,
      x + (copy - 0.5) * racks[weapon].spacing,
      racks[weapon].height,
      z,
      side,
    ),
  ),
);
export const LAB_GUNS = LAB_STANDS.map(({ weapon, x, z, side }) =>
  gun(racks[weapon].lab, weapon, x, racks[weapon].height, z, side),
);
export const GUNS = [...rangeGuns, ...LAB_GUNS];

const definitions = [...balls, ...GUNS, ...challengeBalls];
export const EQUIPMENT: Record<number, EquipmentDefinition> =
  Object.fromEntries(definitions.map((item) => [item.id, item]));
export const EQUIPMENT_CAPACITY =
  Math.max(...definitions.map((item) => item.id)) + 1;
