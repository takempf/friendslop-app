import { EQUIPMENT, EQUIPMENT_CAPACITY } from "@/gameplay/equipment/equipment";
import * as THREE from "three";
import {
  TARGET_KINDS,
  type TargetCandidate,
  type TargetProvider,
  type TargetingContext,
} from "@/engine/targeting/types";
import { INTERACTION_RANGE } from "@/constants/basketball";
import { gameConfig } from "@/config";
import type { RapierRigidBody } from "@react-three/rapier";
import type Rapier from "@dimforge/rapier3d-compat";

/** Window during which a just-thrown item cannot be re-grabbed. */
const RETHROW_LOCKOUT_MS = 250;

export interface EquipmentProviderOptions {
  bodyRefs: React.MutableRefObject<(RapierRigidBody | null)[]>;
  lastThrowRef: React.MutableRefObject<{ idx: number; time: number }>;
}

export class EquipmentProvider implements TargetProvider {
  public readonly kind = TARGET_KINDS.equipment;
  private readonly candidates = Array.from(
    { length: EQUIPMENT_CAPACITY },
    (_, index) => ({
      id: `equipment:${index}`,
      kind: this.kind,
      index,
      point: new THREE.Vector3(),
      centerHitDistance: -1,
    }),
  );
  private readonly ray: Rapier.Ray;

  private bodyRefs: React.MutableRefObject<(RapierRigidBody | null)[]>;
  private lastThrowRef: React.MutableRefObject<{ idx: number; time: number }>;

  constructor(options: EquipmentProviderOptions, rapier: typeof Rapier) {
    this.bodyRefs = options.bodyRefs;
    this.lastThrowRef = options.lastThrowRef;
    this.ray = new rapier.Ray(new THREE.Vector3(), new THREE.Vector3());
  }

  public get assistDiameter(): number {
    return gameConfig.aimAssistGrabDiameter;
  }

  public isActive(ctx: TargetingContext): boolean {
    return !ctx.isHoldingEquipment;
  }

  public collect(
    ctx: TargetingContext,
    out: TargetCandidate[],
    ray: THREE.Ray,
  ): void {
    const bodies = this.bodyRefs.current;
    const lastThrow = this.lastThrowRef.current;
    const now = performance.now();
    this.ray.origin = ray.origin;
    this.ray.dir = ray.direction;

    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      if (!body || EQUIPMENT[i]?.automatic) continue;
      if (i === lastThrow.idx && now - lastThrow.time < RETHROW_LOCKOUT_MS) {
        continue;
      }

      const candidate = this.candidates[i];
      candidate.point.copy(body.translation());
      if (
        candidate.point.distanceToSquared(ctx.cameraPosition) >
        INTERACTION_RANGE ** 2
      )
        continue;

      // Use the pickup volume, including offset and rotated gun colliders.
      let nearest = -1;
      const count = body.numColliders();
      for (let j = 0; j < count; j++) {
        const hit = body.collider(j).castRay(this.ray, INTERACTION_RANGE, true);
        if (hit >= 0 && (nearest < 0 || hit < nearest)) nearest = hit;
      }
      candidate.centerHitDistance = nearest;
      out.push(candidate);
    }
  }
}
