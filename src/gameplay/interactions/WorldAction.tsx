import { useEffect, useMemo } from "react";
import { Vector3 } from "three";
import { targetingSystem } from "@/engine/targeting/TargetingSystem";
import { TARGET_KINDS, type TargetProvider } from "@/engine/targeting/types";
import { panelHitDistance } from "@/engine/targeting/screenRay";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";

/** A world interaction uses the same reticle ranking, range and occlusion as pickups. */
export function WorldAction({
  id,
  position,
  panel,
  onInteract,
  allowWhileHolding = false,
}: {
  id: string;
  position: [number, number, number];
  panel?: { width: number; height: number; axis?: "x" | "z" };
  onInteract: () => void;
  allowWhileHolding?: boolean;
}) {
  const { heldEntityRef, worldActions } = useEquipment();
  const [x, y, z] = position;
  const width = panel?.width,
    height = panel?.height,
    axis = panel?.axis;
  const provider = useMemo<TargetProvider>(() => {
    const point = new Vector3(x, y, z);
    const face = width && height ? { width, height, axis } : null;
    return {
      kind: TARGET_KINDS.worldAction,
      assistDiameter: 0.25,
      isActive: (ctx) => allowWhileHolding || !ctx.isHoldingEquipment,
      collect(ctx, out, ray) {
        if (ctx.cameraPosition.distanceTo(point) <= 2.5)
          out.push({
            id,
            kind: TARGET_KINDS.worldAction,
            point,
            centerHitDistance: face
              ? panelHitDistance(ray, point, face)
              : undefined,
          });
      },
    };
  }, [id, x, y, z, width, height, axis, allowWhileHolding]);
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
