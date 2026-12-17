import { LANES, RANGE } from "@/constants/range";
import { RACK_SLOT_POSITIONS } from "@/constants/basketball";

export type EquipmentKind = "basketball" | "gun";
export interface EquipmentDefinition {
  id: number;
  kind: EquipmentKind;
  spawn: [number, number, number];
  variant?: "falcon9" | "dragon" | "cmp150";
}

const balls: EquipmentDefinition[] = RACK_SLOT_POSITIONS.map((spawn, id) => ({
  id,
  kind: "basketball",
  spawn,
}));

// IDs 8–15 and 22 are retired. Never shift a live network identity into an old slot.
const FIRST_GUN_ID = 16;
export const GUNS: EquipmentDefinition[] = (
  ["falcon9", "dragon", "cmp150"] as const
).flatMap((variant, i) =>
  Array.from({ length: 2 }, (_, copy) => ({
    id: FIRST_GUN_ID + i * 2 + copy,
    kind: "gun" as const,
    variant,
    spawn: [
      LANES[i] + RANGE.rackOffset + (copy - 0.5) * 0.85,
      [1.06, 1.141, 1.105][i],
      RANGE.rackZ,
    ] as [number, number, number],
  })),
);

const definitions = [...balls, ...GUNS];
export const EQUIPMENT: Record<number, EquipmentDefinition> =
  Object.fromEntries(definitions.map((item) => [item.id, item]));
export const EQUIPMENT_CAPACITY =
  Math.max(...definitions.map((item) => item.id)) + 1;
