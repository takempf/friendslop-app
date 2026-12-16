import { useEffect, useMemo } from "react";
import { Vector3 } from "three";
import { targetingSystem } from "@/targeting/TargetingSystem";
import type { TargetProvider } from "@/targeting/types";
import { useEquipment } from "./EquipmentContext";

/** A world interaction uses the same reticle ranking, range and occlusion as pickups. */
export function WorldAction({
  id,
  position,
  onInteract,
  allowWhileHolding = false,
}: {
  id: string;
  position: [number, number, number];
  onInteract: () => void;
  allowWhileHolding?: boolean;
}) {
  const { heldEntityRef, worldActions } = useEquipment();
  const [x, y, z] = position;
  const provider = useMemo<TargetProvider>(() => {
    const point = new Vector3(x, y, z);
    return {
      kind: "world-action",
      isActive: (ctx) => allowWhileHolding || !ctx.isHoldingEquipment,
      collect(ctx, out) {
        if (ctx.cameraPosition.distanceTo(point) <= 2.5)
          out.push({ id, kind: "world-action", point });
      },
    };
  }, [id, x, y, z, allowWhileHolding]);
  useEffect(() => targetingSystem.registerProvider(provider), [provider]);
  // The equipment controller resolves each interaction in input order.
  useEffect(() => {
    const actions = worldActions.current;
    actions.set(id, () => {
      if (allowWhileHolding || heldEntityRef.current === -1) onInteract();
    });
    return () => {
      actions.delete(id);
    };
  }, [worldActions, id, onInteract, allowWhileHolding, heldEntityRef]);
  return null;
}
