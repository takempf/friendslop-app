import { useRapier } from "@react-three/rapier";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import type { Cast } from "./ballistics";
import type { Vector3Like } from "three";
import { propData } from "@/gameplay/props/PropWorld";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { EQUIPMENT, GUNS } from "@/gameplay/equipment";
import { useRangeSession } from "./FiringRangeProvider";

// The gun and its holder must never obstruct their own muzzle.
export function useRangeCast(): Cast {
  const { world, rapier } = useRapier();
  return rangeCast(world, rapier);
}

type Physics = ReturnType<typeof useRapier>;
export function rangeCast(
  world: Physics["world"],
  rapier: Physics["rapier"],
): Cast {
  return (origin, direction, limit, contact) => {
    const hit = world.castRay(
      new rapier.Ray(origin, direction),
      limit,
      true,
      undefined,
      GROUND_RAY_COLLISION_GROUPS,
    );
    if (hit && contact) {
      const data = propData(hit.collider.parent());
      contact.prop = data?.physicsProp;
      if (data?.panels)
        contact.face = data.panels.findIndex(
          (panel) => panel.handle === hit.collider.handle,
        );
    }
    return hit?.timeOfImpact;
  };
}

/** Validate possession and expiry before the player's actions on every step. */
export function useRangeRules() {
  const range = useRangeSession();
  const cast = useRangeCast();
  const { heldEntityRef, entityGameData, ownedEntityIds } = useEquipment();
  return (deadlineMs: number, player: Vector3Like) => {
    // The timeline is monotonic. Convert once to the epoch seconds used by
    // existing trial records, targets and effects, including catch-up steps.
    const now = (performance.timeOrigin + deadlineMs) / 1000;
    const weapon = EQUIPMENT[heldEntityRef.current]?.variant;
    const trial = range.winner;
    const armed =
      !weapon &&
      trial?.owner === range.myId &&
      GUNS.some(({ id }) => {
        const data = entityGameData.current.get(id);
        return (
          ownedEntityIds.current.has(id) &&
          data?.mine === true &&
          data.trialId === trial.id
        );
      });
    // Resolve the elapsed interval before expiring the trial at this tick.
    // Projectiles keep flying even after the player puts the gun down.
    range.advanceBullets(now, cast);
    range.update(now, player, weapon, armed);
  };
}
