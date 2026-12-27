import * as THREE from "three";
import {
  TARGET_KINDS,
  type TargetCandidate,
  type TargetProvider,
  type TargetingContext,
} from "@/engine/targeting/types";
import {
  HOOPS,
  type Hoop,
  RIM_Y,
  BACKBOARD_SQUARE_WIDTH,
  BACKBOARD_SQUARE_HEIGHT,
} from "@/constants/basketball";
import { gameConfig } from "@/config";

const HALF_SQUARE_WIDTH = BACKBOARD_SQUARE_WIDTH / 2;
const HALF_PI = Math.PI / 2;
const AIM_POINT_Y = RIM_Y + BACKBOARD_SQUARE_HEIGHT;
// Slide across the square toward the shooter's wing, using each board's
// inward normal to measure depth. Keep the target clear of its collider.
export function computeHoopAimPoint(
  { rim, faceX, end }: Hoop,
  cameraPosition: THREE.Vector3,
  out: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  const depth = (faceX - cameraPosition.x) * end;
  const angle = Math.atan2(cameraPosition.z - rim.z, Math.max(0, depth));
  const offset = (angle / HALF_PI) * HALF_SQUARE_WIDTH;
  return out.set(faceX - end * 0.05, AIM_POINT_Y, rim.z + offset);
}

export class HoopProvider implements TargetProvider {
  public readonly kind = TARGET_KINDS.hoop;
  private readonly targets = HOOPS.map((hoop, index) => ({
    hoop,
    candidate: {
      id: `hoop:${hoop.end}`,
      kind: this.kind,
      index,
      point: new THREE.Vector3(),
    },
  }));

  public get assistDiameter(): number {
    return gameConfig.aimAssistDiameter;
  }

  public isActive(ctx: TargetingContext): boolean {
    return (
      ctx.isHoldingEquipment &&
      (!ctx.heldEquipmentKind || ctx.heldEquipmentKind === "basketball")
    );
  }

  public collect(ctx: TargetingContext, out: TargetCandidate[]): void {
    for (const { hoop, candidate } of this.targets) {
      computeHoopAimPoint(hoop, ctx.cameraPosition, candidate.point);
      out.push(candidate);
    }
  }
}
