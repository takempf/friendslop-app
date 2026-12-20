import { useEffect, useMemo } from "react";
import { Vector3 } from "three";
import { targetingSystem } from "@/targeting/TargetingSystem";
import { TARGET_KINDS, type TargetProvider } from "@/targeting/types";
import { panelHitDistance } from "@/targeting/screenRay";
import { useEquipment } from "./EquipmentContext";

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
  panel?: { width: number; height: number; x?: number };
  onInteract: () => void;
  allowWhileHolding?: boolean;
}) {
  const { heldEntityRef, worldActions } = useEquipment();
  const [x, y, z] = position;
  const width = panel?.width,
    height = panel?.height,
    faceX = panel?.x;
  const provider = useMemo<TargetProvider>(() => {
    const point = new Vector3(x, y, z);
    const face = width && height ? { width, height, x: faceX } : null;
    return {
      kind: TARGET_KINDS.worldAction,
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
  }, [id, x, y, z, width, height, faceX, allowWhileHolding]);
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
