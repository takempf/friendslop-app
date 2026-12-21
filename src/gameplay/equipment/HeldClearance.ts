import type Rapier from "@dimforge/rapier3d-compat";
import { MathUtils, Quaternion, Vector3 } from "three";
import { HELD_BALL_COLLISION_GROUPS } from "@/constants/physics";

const GAP = 0.012;
const BUFFER = 0.12;

/** Sweep the actual oriented shapes from inside the player capsule. The
 * grip can be off centre, so retract the whole assembly by one translation.
 * Fixed ticks own the extension spring. Previewing a frame or firing a shot
 * samples the same limit without winding the spring a second time. */
export class HeldClearance {
  private body?: Rapier.RigidBody;
  private shapes: {
    shape: Rapier.Shape;
    offset: Vector3;
    rotation: Quaternion;
  }[] = [];
  private readonly anchor = new Vector3();
  private readonly path = new Vector3();
  private readonly shoulder = new Vector3();
  private readonly start = new Vector3();
  private readonly orientation = new Quaternion();
  private extension = 1;
  private readonly flags: number;
  private readonly world: Rapier.World;

  constructor(rapier: typeof Rapier, world: Rapier.World) {
    this.world = world;
    this.flags =
      rapier.QueryFilterFlags.EXCLUDE_DYNAMIC |
      rapier.QueryFilterFlags.EXCLUDE_SENSORS;
  }

  reset() {
    this.body = undefined;
    this.extension = 1;
  }

  constrain(
    body: Rapier.RigidBody,
    eye: Vector3,
    position: Vector3,
    rotation: Quaternion,
    delta: number,
    secondsAhead = 0,
    view?: Quaternion,
  ) {
    const count = body.numColliders();
    if (!count) return;
    // A destructible prop can lose colliders while in hand.
    if (body !== this.body || count !== this.shapes.length) {
      if (body !== this.body) this.reset();
      this.body = body;
      this.shapes = Array.from({ length: count }, (_, i) => {
        const c = body.collider(i);
        return {
          shape: c.shape,
          offset: new Vector3().copy(c.translationWrtParent()!),
          rotation: new Quaternion().copy(c.rotationWrtParent()!),
        };
      });
    }
    const anchor = this.anchor.copy(eye);
    // Keep the retracted centre below the lens and away from low ceilings.
    anchor.y -= 0.33;
    if (count === 1)
      anchor.sub(
        this.start.copy(this.shapes[0].offset).applyQuaternion(rotation),
      );
    // Retain the lateral grip in camera space when tucking a first-person
    // model. Sweep this short path too, e.g. when leaning into a corner.
    if (view) {
      const shoulder = this.shoulder.set(1, 0, 0).applyQuaternion(view);
      const side = this.path.subVectors(position, anchor).dot(shoulder);
      shoulder.multiplyScalar(MathUtils.clamp(side, -0.17, 0.17));
      shoulder.y += 0.15;
      const length = shoulder.length();
      shoulder.divideScalar(length);
      anchor.addScaledVector(
        shoulder,
        this.travel(body, rotation, shoulder, length),
      );
    }
    const path = this.path.subVectors(position, anchor);
    const distance = path.length();
    if (distance < 1e-6) return;
    path.divideScalar(distance);
    const reach = this.travel(body, rotation, path, distance + BUFFER);
    // Round off first contact and ease back out. A sudden turn can exhaust
    // the buffer in one frame, so contact is always a hard upper bound.
    const gap = reach - distance;
    const limit =
      gap >= BUFFER
        ? distance
        : gap <= -BUFFER
          ? reach
          : distance - (BUFFER - gap) ** 2 / (4 * BUFFER);
    const extension = Math.min(
      Math.max(0, limit / distance),
      MathUtils.damp(this.extension, 1, 16, delta || secondsAhead),
    );
    if (delta > 0) this.extension = extension;
    if (extension < 1)
      position.addScaledVector(path, (extension - 1) * distance);
  }

  private travel(
    body: Rapier.RigidBody,
    rotation: Quaternion,
    path: Vector3,
    reach: number,
  ) {
    for (const part of this.shapes) {
      const hit = this.world.castShape(
        this.start.copy(part.offset).applyQuaternion(rotation).add(this.anchor),
        this.orientation.multiplyQuaternions(rotation, part.rotation),
        path,
        part.shape,
        GAP,
        reach,
        false,
        this.flags,
        HELD_BALL_COLLISION_GROUPS,
        undefined,
        body,
      );
      if (hit) reach = Math.min(reach, hit.time_of_impact);
    }
    return reach;
  }
}
