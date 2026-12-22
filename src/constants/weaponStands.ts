import { LAB } from "./lab";
import { RANGE } from "./range";

import type { WeaponId } from "@/gameplay/equipment/weapons";

const variants = ["falcon9", "dragon", "cmp150", "b36"] as const;
export interface WeaponStand {
  weapon: WeaponId;
  x: number;
  z: number;
  width: number;
  depth: number;
  side: boolean;
}
export const RANGE_STANDS: WeaponStand[] = variants.map((weapon, i) => ({
  weapon,
  // The bolt-action stand fits between the pistol and the Dragon.
  x:
    RANGE.x +
    (weapon === "b36" ? -0.5 : i - 1) * RANGE.laneWidth +
    RANGE.rackOffset,
  z: RANGE.rackZ,
  width: weapon === "b36" ? 2.66 : 2.12,
  depth: 1.1,
  side: false,
}));
export const LAB_STANDS: WeaponStand[] = variants.map((weapon, i) => ({
  weapon,
  x: LAB.rackX,
  // Extend away from the central walking aisle.
  z: LAB.rackZ + (weapon === "b36" ? 2 : 1 - i) * 1.25,
  width: 1.1,
  depth: 1.21,
  side: true,
}));
