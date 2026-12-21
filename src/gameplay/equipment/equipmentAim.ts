import type { Camera, Vector3 } from "three";
import type { ActiveDevice } from "@/engine/input/actions";
import type { AimState, TargetingConfig } from "@/engine/targeting/types";
import { screenToWorldDirection } from "@/engine/targeting/screenRay";
import {
  autoAimEnabled,
  resolveAssistStrengths,
  type AutoAimSettings,
} from "@/engine/targeting/assistPolicy";
import { pickAssistedDirection } from "@/engine/targeting/throwCorrection";
import type { EquipmentBehavior } from "./EquipmentBehavior";

/** Requested direction before inertia and kick. Interaction highlights and a
 * previous device's lock must never steer an item. */
export function resolveEquipmentAim(
  camera: Camera,
  aspect: number,
  aim: AimState,
  behavior: Pick<EquipmentBehavior, "use" | "aimTargetKind">,
  device: ActiveDevice,
  config: TargetingConfig & AutoAimSettings,
  out: Vector3,
): Vector3 {
  const assisted =
    aim.targetKind === behavior.aimTargetKind && autoAimEnabled(device, config);
  if (aim.isManualAiming || (behavior.use && assisted))
    return screenToWorldDirection(
      camera,
      aim.screenX,
      aim.screenY,
      aspect,
      out,
    );

  out.set(0, 0, -1).applyQuaternion(camera.quaternion);
  if (!assisted) return out;
  const assist = resolveAssistStrengths(device, config);
  return pickAssistedDirection(
    out,
    aim.targetPoint,
    camera.position,
    assist.yaw,
    assist.pitch,
    out,
  );
}
