import { LAB } from "./lab";
import { RANGE } from "./range";

import type { WeaponId } from "@/gameplay/equipment/weapons";

// Keep the original registry order while filling the two gaps in the range.
const locations = [
  { weapon: "falcon9", lane: -1, lab: 1 },
  { weapon: "dragon", lane: 0, lab: 0 },
  { weapon: "cmp150", lane: 1, lab: -1 },
  { weapon: "b36", lane: -0.5, lab: 2 },
  { weapon: "kestrel", lane: 0.5, lab: 3 },
] as const;
export interface WeaponStand {
  weapon: WeaponId;
  x: number;
  z: number;
  width: number;
  depth: number;
  side: boolean;
}
export const RANGE_STANDS: WeaponStand[] = locations.map(
  ({ weapon, lane }) => ({
    weapon,
    x: RANGE.x + lane * RANGE.laneWidth + RANGE.rackOffset,
    z: RANGE.rackZ,
    width: weapon === "b36" ? 2.66 : 2.12,
    depth: 1.1,
    side: false,
  }),
);
export const LAB_STANDS: WeaponStand[] = locations.map(({ weapon, lab }) => ({
  weapon,
  x: LAB.rackX,
  // Extend away from the central walking aisle.
  z: LAB.rackZ + lab * 1.25,
  width: 1.1,
  depth: 1.21,
  side: true,
}));
