import {
  TARGET_KINDS,
  type TargetCandidate,
  type TargetProvider,
  type TargetingContext,
} from "@/engine/targeting/types";
import type { Ray } from "three";
import {
  INTERACTION_RANGE,
  SCOREBOARDS,
  RESET_BUTTON_SIZE,
} from "@/constants/basketball";
import { panelHitDistance } from "@/engine/targeting/screenRay";

export class ResetButtonProvider implements TargetProvider {
  public readonly kind = TARGET_KINDS.resetButton;
  public readonly assistDiameter = 0.25;

  public isActive(ctx: TargetingContext): boolean {
    return !ctx.isHoldingEquipment;
  }

  public collect(
    ctx: TargetingContext,
    out: TargetCandidate[],
    ray: Ray,
  ): void {
    for (const { id, button } of SCOREBOARDS) {
      if (button.distanceTo(ctx.cameraPosition) > INTERACTION_RANGE) continue;
      out.push({
        id,
        kind: this.kind,
        point: button,
        centerHitDistance: panelHitDistance(ray, button, RESET_BUTTON_SIZE),
      });
    }
  }
}
