import { Euler, Quaternion, Vector3, type Camera } from "three";
import { BASE_FOV } from "@/components/3d/PlayerController/fieldOfView";
import { GRAVITY } from "@/constants/physics";
import { MAX_DISTANCE, type Cast } from "./ballistics";
import { boreY } from "./gunModels";
import type { RangeSession } from "./RangeSession";
import type { WeaponDefinition, WeaponState } from "./weapons";

const baseScale = Math.tan((BASE_FOV * Math.PI) / 360);

export interface EquippedGun {
  id: number;
  ownerVersion: number;
  reset: number;
  state: WeaponState;
  lock: number;
  whipUntil: number;
  time: number;
}

/** The local barrel runs down -Z through (0,boreY,0). Pivot about that
 * line so a close target can be aimed at without lateral parallax. */
export class GunPose {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly muzzle = new Vector3();
  readonly forward = new Vector3();
  private readonly euler = new Euler();
  private readonly aim = new Vector3();

  solve(
    def: WeaponDefinition,
    gun: EquippedGun | null,
    view: Camera,
    ray: Vector3,
    manual: boolean,
    moving: boolean,
    range: RangeSession,
    cast: Cast,
  ) {
    const state = gun?.state;
    const now = gun?.time ?? 0;
    const swing = gun ? Math.max(0, gun.whipUntil - now) / 0.35 : 0;
    const bob = moving ? Math.sin(now * 11) * 0.006 : 0;
    const matrix = view.projectionMatrix.elements;
    const width = Math.min(1, 0.78 / (matrix[0] * baseScale));
    const height = 1 / (matrix[5] * baseScale);
    const { hold } = def;
    const pivot = this.position
      .set(
        hold[0] * width,
        (hold[1] * (1 + height)) / 2 +
          bob -
          (state?.reloadUntil ? 0.18 : 0) +
          boreY,
        hold[2] - Math.sin(swing * Math.PI) * 0.35,
      )
      .applyQuaternion(view.quaternion)
      .add(view.position);

    // Find depth under the displayed reticle, including while it eases between
    // locks. Only the CMP's explicit follow mode overrides the cursor.
    const eye = view.position;
    const time = range.stepTime;
    const wall = cast(eye, ray, MAX_DISTANCE) ?? MAX_DISTANCE;
    const hit = range.trace(eye, ray, wall, time);
    const aim = this.aim
      .copy(eye)
      .addScaledVector(
        ray,
        Math.max(hit?.distance ?? wall, -def.muzzleZ - hold[2] + 0.15),
      );
    const lock = gun?.lock ?? -1;
    if (lock >= 0) aim.copy(range.target(lock, time).point);
    const flight = Math.max(0, pivot.distanceTo(aim) + def.muzzleZ) / def.speed;
    // Lead a moving bull only while tracking it. Preserve the cursor's
    // offset on the face and never change the path once the bullet leaves.
    const tracked =
      lock >= 0 ? lock : !manual && hit?.points === 10 ? hit.index : -1;
    if (tracked >= 0 && range.winner) {
      aim.add(
        range
          .target(tracked, time + flight)
          .point.sub(range.target(tracked, time).point),
      );
    }
    aim.y -= 0.5 * GRAVITY * flight * flight;

    const recoil = state?.recoil ?? 0;
    const steady = manual || tracked >= 0 ? 0.4 : 1;
    const climb = recoil * steady;
    const drift = (climb / def.recoil) * def.spread * 0.5 * Math.sin(now * 17);
    const local = aim
      .sub(pivot)
      .normalize()
      .applyQuaternion(this.rotation.copy(view.quaternion).invert());
    this.euler.set(
      Math.asin(Math.max(-1, Math.min(1, local.y))) + climb,
      Math.atan2(-local.x, -local.z) + drift,
      state?.reloadUntil ? -0.4 : 0,
      "YXZ",
    );
    this.rotation.setFromEuler(this.euler).premultiply(view.quaternion);
    this.forward.set(0, 0, -1).applyQuaternion(this.rotation);
    this.position
      .addScaledVector(this.forward, -recoil * 0.6)
      .sub(this.aim.set(0, boreY, 0).applyQuaternion(this.rotation));
    this.muzzle
      .set(0, boreY, def.muzzleZ)
      .applyQuaternion(this.rotation)
      .add(this.position);
  }
}
