import { LAB } from "@/constants/lab";
import { LANES, RANGE } from "@/constants/range";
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
  variant?: WeaponId;
  handling: Handling;
}

const balls: EquipmentDefinition[] = RACK_SLOT_POSITIONS.map((spawn, id) => ({
  id,
  kind: "basketball",
  handling: { massKg: BALL_MASS, lengthM: BALL_RADIUS * 2 },
  spawn,
}));

// IDs 8–15 and 22 are retired. Never shift a live network identity into an old slot.
const FIRST_GUN_ID = 16;
const variants = ["falcon9", "dragon", "cmp150"] as const;
const heights = [1.06, 1.141, 1.105];
const rangeGuns: EquipmentDefinition[] = variants.flatMap((variant, i) =>
  Array.from({ length: 2 }, (_, copy) => ({
    id: FIRST_GUN_ID + i * 2 + copy,
    kind: "gun" as const,
    variant,
    handling: WEAPONS[variant],
    spawn: [
      LANES[i] + RANGE.rackOffset + (copy - 0.5) * 0.85,
      heights[i],
      RANGE.rackZ,
    ] as [number, number, number],
  })),
);

export const LAB_GUNS: EquipmentDefinition[] = variants.map((variant, i) => ({
  id: 23 + i,
  kind: "gun",
  variant,
  handling: WEAPONS[variant],
  spawn: [LAB.rackX, heights[i], LAB.rackZ + (1 - i) * 1.25],
}));
export const GUNS = [...rangeGuns, ...LAB_GUNS];

const definitions = [...balls, ...GUNS];
export const EQUIPMENT: Record<number, EquipmentDefinition> =
  Object.fromEntries(definitions.map((item) => [item.id, item]));
export const EQUIPMENT_CAPACITY =
  Math.max(...definitions.map((item) => item.id)) + 1;
