import { LAB } from "./lab";
import { LANES, RANGE } from "./range";

const variants = ["falcon9", "dragon", "cmp150"] as const;
export interface WeaponStand {
  weapon: (typeof variants)[number];
  x: number;
  z: number;
  width: number;
  depth: number;
  side: boolean;
}
export const RANGE_STANDS: WeaponStand[] = variants.map((weapon, lane) => ({
  weapon,
  x: LANES[lane] + RANGE.rackOffset,
  z: RANGE.rackZ,
  width: 2.12,
  depth: 1.1,
  side: false,
}));
export const LAB_STANDS: WeaponStand[] = variants.map((weapon, i) => ({
  weapon,
  x: LAB.rackX,
  z: LAB.rackZ + (1 - i) * 1.25,
  width: 1.1,
  depth: 1.21,
  side: true,
}));
