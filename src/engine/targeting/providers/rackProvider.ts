import { Vector3 } from "three";
import type { useRapier } from "@react-three/rapier";
import { INTERACTION_RANGE, RACK_HEIGHT } from "@/constants/basketball";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import type { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { fitsRack, rackClear } from "@/gameplay/equipment/racks";
import { TARGET_KINDS, type TargetProvider } from "@/engine/targeting/types";

// Aim at the empty bowl or cradle, below the pickup point of a seated item.
const seats = Object.values(EQUIPMENT)
  .filter((item) => !item.automatic)
  .map(({ id, kind, spawn }) => ({
    id: "rack:" + id,
    index: id,
    kind: TARGET_KINDS.rack,
    centerHitDistance: -1,
    point: new Vector3(
      spawn[0],
      kind === "basketball" ? RACK_HEIGHT + 0.01 : 1,
      spawn[2],
    ),
  }));

export function rackProvider(
  {
    bodyRefs,
    heldEntityRef,
    rackSlots,
  }: Pick<
    ReturnType<typeof useEquipment>,
    "bodyRefs" | "heldEntityRef" | "rackSlots"
  >,
  { rapier, world }: Pick<ReturnType<typeof useRapier>, "rapier" | "world">,
): TargetProvider {
  return {
    kind: TARGET_KINDS.rack,
    assistDiameter: 0.36,
    isActive: () => heldEntityRef.current >= 0,
    collect(_ctx, out, ray) {
      const id = heldEntityRef.current;
      const body = bodyRefs.current[id];
      if (!body) return;
      // Use physical tolerances so an adjacent hole cannot steal a drop
      // at the far end of the interaction range.
      const radius = EQUIPMENT[id].kind === "basketball" ? 0.14 : 0.28;
      for (const seat of seats) {
        if (
          seat.point.distanceToSquared(ray.origin) > INTERACTION_RANGE ** 2 ||
          ray.distanceSqToPoint(seat.point) > radius ** 2 ||
          !fitsRack(id, seat.index) ||
          rackSlots.current.includes(seat.index)
        )
          continue;
        if (rackClear(rapier, world, body, seat.index)) {
          seat.centerHitDistance = seat.point.distanceTo(ray.origin);
          out.push(seat);
        }
      }
    },
  };
}
