import type Rapier from "@dimforge/rapier3d-compat";
import { type Quaternion, Vector3 } from "three";
import { POOL } from "@/constants/lab";
import { GRAVITY } from "@/constants/physics";
import type { Point } from "@/world/summit/layout";

const velocity = new Vector3(),
  impulse = new Vector3(),
  point = new Vector3(),
  arm = new Vector3();

// Lift is the ratio of displaced water weight to body weight when submerged.
export interface Buoyancy {
  size: Point;
  mass: number;
  lift: number;
}

export function nearPool(position: Vector3, margin = 0) {
  return (
    position.y < 0.8 + margin &&
    Math.abs(position.x - POOL.x) < POOL.halfX + 2 + margin &&
    Math.abs(position.z - POOL.z) < POOL.halfZ + 2 + margin
  );
}

// Sample eight displaced volumes in body space. An immersed corner pushes
// upward independently, producing a righting torque on tilted crates.
export function float(
  {
    body,
    position,
    rotation,
  }: { body: Rapier.RigidBody; position: Vector3; rotation: Quaternion },
  { size: [w, h, d], mass, lift }: Buoyancy,
  dt: number,
) {
  if (!nearPool(position)) return false;
  const v = body.linvel(),
    spin = body.angvel(),
    com = body.worldCom();
  const half = Math.min(w, h, d) * 0.48;
  let wet = false;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        arm
          .set(sx * w * 0.29, sy * h * 0.29, sz * d * 0.29)
          .applyQuaternion(rotation);
        point.copy(position).add(arm);
        const fraction = Math.min(1, 0.5 + (POOL.water - point.y) / (2 * half));
        if (
          fraction <= 0 ||
          Math.abs(point.x - POOL.x) > POOL.halfX ||
          Math.abs(point.z - POOL.z) > POOL.halfZ
        )
          continue;
        wet = true;
        velocity.crossVectors(spin, arm.copy(point).sub(com)).add(v);
        impulse.copy(velocity).multiplyScalar(-3.1);
        impulse.y += -GRAVITY * lift - velocity.y * 2.2;
        body.applyImpulseAtPoint(
          impulse.multiplyScalar((mass * fraction * dt) / 8),
          point,
          false,
        );
      }
  return wet;
}
