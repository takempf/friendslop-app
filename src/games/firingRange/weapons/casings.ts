import type { Ray, World } from "@dimforge/rapier3d-compat";
import {
  Matrix4,
  Object3D,
  Quaternion,
  Vector3,
  type InstancedMesh,
} from "three";
import { GRAVITY, GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { flightPosition } from "@/games/firingRange/ballistics/ballistics";
import { ejectionTime, slideTravel } from "./gunModels";
import { recoilTravel } from "./gunPose";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import { caseHalfLength, ejectionOrigin } from "./kestrel";
import { WeaponMesh } from "./weaponMesh";

const release = new Vector3(0.011, 0.005, -0.029);
export const casingCapacity = 48;

// A rolled mouth, hollow interior, extractor groove and recessed primer.
// The long axis is local Z, with the open end facing the muzzle.
export function brassGeometry() {
  const kit = new WeaponMesh();
  kit.turned("gold", 0, [
    [-8.8, 4],
    [-9.6, 4],
    [-9.6, 4.6],
    [-9.3, 4.8],
    [6.7, 4.8],
    [7.3, 4.1],
    [8.3, 4.1],
    [8.3, 4.95],
    [9.4, 4.95],
    [9.6, 4.6],
    [9.6, 2.2],
    [9.3, 2.2],
  ]);
  kit.turned("bronze", 0, [
    [9.4, 2.2],
    [9.4, 0],
  ]);
  kit.turned("recess", 0, [
    [4, 0],
    [4, 4],
    [-8.8, 4],
  ]);
  return kit.finish();
}

type Casing = {
  point: Vector3;
  velocity: Vector3;
  rotation?: Quaternion;
  tumble: Vector3;
  spin: number;
  pitch: number;
  time: number;
  expires: number;
  contacts: number;
  resting: boolean;
  rifle: boolean;
  rimmed: boolean;
  // Cache the next swept interval so rendering at 144 Hz doesn't require
  // more queries or advance past a contact before its sound plays.
  until: number;
  normal?: Vector3;
};
type Clink = (
  position: [number, number, number],
  speed: number,
  pitch: number,
) => void;
const axis = new Vector3(0, 0, 1);
const radius = 0.005;

export class Casings {
  private readonly world: World;
  private readonly ray: Ray;
  private readonly active: Casing[] = [];
  private readonly delta = new Vector3();
  private readonly transform = new Object3D();
  private readonly spin = new Quaternion();

  constructor(world: World, RayClass: typeof Ray) {
    this.world = world;
    this.ray = new RayClass(new Vector3(), new Vector3());
  }

  eject(
    id: string,
    time: number,
    weapon: WeaponId,
    muzzle: Vector3,
    flight: Vector3,
    shotRight?: [number, number, number],
    shooterVelocity?: [number, number, number],
    slot = 0,
  ) {
    const forward = flight.clone().normalize();
    if (!forward.lengthSq()) return;
    // Older shots only supplied the barrel axis. A new pistol shot also
    // carries its right vector so steep and rolled shots keep the same port.
    const right = shotRight
      ? new Vector3(...shotRight)
      : new Vector3(-forward.z, 0, forward.x);
    const up = new Vector3().crossVectors(right, forward).normalize();
    if (!up.lengthSq()) return;
    right.crossVectors(forward, up);
    let seed = 0;
    for (let i = 0; i < id.length; i++)
      seed = Math.imul(seed, 31) + id.charCodeAt(i);
    const random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

    const rimmed = weapon === "kestrel";
    const pistol = weapon === "falcon9";
    const rifle = weapon === "b36";
    const def = WEAPONS[weapon];
    const point = muzzle.clone();
    let rotation;
    if (pistol || rifle || rimmed) {
      // The B-36 sends the port position on extraction, after the shot.
      if (pistol) {
        time += ejectionTime;
        const z =
          release.z +
          slideTravel(ejectionTime) +
          recoilTravel(def, ejectionTime);
        point
          .addScaledVector(forward, def.muzzleZ - z)
          .addScaledVector(right, release.x)
          .addScaledVector(up, release.y);
      }
      rotation = new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(right, up, forward.clone().negate()),
      );
      if (rimmed) point.add(ejectionOrigin(slot).applyQuaternion(rotation));
    } else {
      point
        .addScaledVector(forward, def.muzzleZ + 0.05)
        .addScaledVector(right, 0.035);
    }
    const velocity = right
      .clone()
      .multiplyScalar(1.9 + random() * 0.95)
      .addScaledVector(forward, -0.7 + random() * 0.55);
    const lift = 1.15 + random() * 0.65;
    if (pistol || rifle || rimmed) {
      if (rimmed) {
        velocity
          .copy(forward)
          .multiplyScalar(-0.65 - random() * 0.35)
          .addScaledVector(right, -0.3 - random() * 0.36)
          .addScaledVector(up, 0.1 + random() * 0.3);
      } else velocity.addScaledVector(up, lift);
      if (shooterVelocity) {
        const motion = this.delta.fromArray(shooterVelocity);
        if (motion.lengthSq() <= 16 ** 2) {
          if (pistol) point.addScaledVector(motion, ejectionTime);
          velocity.add(motion);
        }
      }
    } else velocity.y = lift;
    if (this.active.length >= casingCapacity) this.active.shift();
    this.active.push({
      point,
      velocity,
      rotation,
      rifle,
      rimmed,
      time,
      until: time,
      expires: time + (rotation ? 6 : 2),
      pitch: (rifle ? 0.88 : 1.26) + random() * 0.16,
      tumble: new Vector3(random() - 0.5, 1, random() - 0.5).normalize(),
      spin: 33 + random() * 24,
      contacts: 0,
      resting: false,
    });
  }

  private sweep(casing: Casing) {
    const { ray, delta } = this;
    delta.copy(casing.velocity).multiplyScalar(PHYSICS_STEP);
    delta.y += (GRAVITY * PHYSICS_STEP * PHYSICS_STEP) / 2;
    ray.origin = casing.point;
    ray.dir = delta;
    const hit = this.world.castRayAndGetNormal(
      ray,
      1,
      false,
      undefined,
      GROUND_RAY_COLLISION_GROUPS,
    );
    casing.until = casing.time + PHYSICS_STEP * (hit?.timeOfImpact ?? 1);
    casing.normal = hit ? new Vector3().copy(hit.normal) : undefined;
  }

  private bounce(casing: Casing, normal: Vector3, now: number, clink: Clink) {
    const { point, velocity, rotation } = casing;
    const speed = -velocity.dot(normal);
    point.addScaledVector(normal, casing.rimmed ? 0.00653 : radius);
    if (speed >= 0.45 && now - casing.time < 0.1)
      clink(point.toArray(), speed, casing.pitch);
    casing.contacts++;
    velocity.addScaledVector(normal, speed).multiplyScalar(0.58);
    if (normal.y > 0.55 && (speed < 0.45 || casing.contacts >= 3)) {
      // Lay the long axis along the surface, in the direction of the skid.
      if (velocity.lengthSq())
        rotation?.setFromUnitVectors(axis, velocity.normalize());
      casing.resting = true;
      return;
    }
    velocity.addScaledVector(normal, 0.34 * speed);
    casing.spin *= -0.52;
  }

  advance(
    now: number,
    clink: Clink,
    regular?: InstancedMesh,
    rimmed?: InstancedMesh,
  ) {
    if (regular) regular.count = 0;
    if (rimmed) rimmed.count = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const casing = this.active[i];
      const { point, velocity, rotation, tumble } = casing;
      if (now >= casing.expires) {
        this.active.splice(i, 1);
        continue;
      }
      if (now < casing.time) continue;
      while (!casing.resting && casing.time < now) {
        if (casing.until <= casing.time) this.sweep(casing);
        if (now < casing.until) break;
        const dt = casing.until - casing.time;
        flightPosition(point, velocity, dt, point);
        velocity.y += GRAVITY * dt;
        rotation?.multiply(
          this.spin.setFromAxisAngle(tumble, casing.spin * dt),
        );
        casing.time = casing.until;
        if (casing.normal) {
          // The ray hits on the chord between the two ballistic endpoints.
          // Seat the case on that exact surface before starting the bounce.
          point.y += (GRAVITY * dt * (PHYSICS_STEP - dt)) / 2;
          this.bounce(casing, casing.normal, now, clink);
        }
        // Bound work even when caught between intersecting colliders.
        if (casing.contacts >= 8) casing.resting = true;
      }
      if (!rotation && casing.resting) this.active.splice(i, 1);
      const brass = casing.rimmed ? rimmed : regular;
      if (!brass || !rotation) continue;
      const dt = casing.resting ? 0 : now - casing.time;
      const { transform } = this;
      flightPosition(point, velocity, dt, transform.position);
      if (casing.rifle) transform.scale.set(1.3, 1.3, 2.4);
      else transform.scale.setScalar(1);
      transform.quaternion
        .copy(rotation)
        .multiply(this.spin.setFromAxisAngle(tumble, casing.spin * dt));
      if (casing.rimmed) transform.translateZ(caseHalfLength);
      transform.updateMatrix();
      brass.setMatrixAt(brass.count++, transform.matrix);
    }
    if (regular?.count) regular.instanceMatrix.needsUpdate = true;
    if (rimmed?.count) rimmed.instanceMatrix.needsUpdate = true;
  }
}
