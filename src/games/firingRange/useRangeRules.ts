import { useRapier } from "@react-three/rapier";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import type { Cast } from "./ballistics";
import { Quaternion, Vector3, type Vector3Like } from "three";
import { propData } from "@/gameplay/props/PropWorld";
import { fixedSurfaces } from "@/level/impactSurface";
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
    const ray = new rapier.Ray(origin, direction);
    if (!contact)
      return world.castRay(
        ray,
        limit,
        true,
        undefined,
        GROUND_RAY_COLLISION_GROUPS,
      )?.timeOfImpact;
    const hit = world.castRayAndGetNormal(
      ray,
      limit,
      true,
      undefined,
      GROUND_RAY_COLLISION_GROUPS,
    );
    if (hit) {
      const body = hit.collider.parent();
      const data = propData(body);
      contact.surface =
        data?.surface ?? fixedSurfaces.get(hit.collider) ?? "concrete";
      contact.prop = data?.physicsProp;
      if (data || (body && !body.isFixed()))
        contact.worldNormal = [hit.normal.x, hit.normal.y, hit.normal.z];
      if (data?.panels) {
        contact.face = data.panels.findIndex(
          (panel) => panel.handle === hit.collider.handle,
        );
      } else if (body && data) {
        const inverse = new Quaternion().copy(body.rotation()).invert();
        contact.localPoint = new Vector3()
          .copy(ray.pointAt(hit.timeOfImpact))
          .sub(body.translation())
          .applyQuaternion(inverse)
          .toArray();
        contact.normal = new Vector3()
          .copy(hit.normal)
          .applyQuaternion(inverse)
          .toArray();
      } else if (!body || body.isFixed()) {
        contact.normal = [hit.normal.x, hit.normal.y, hit.normal.z];
      }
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
