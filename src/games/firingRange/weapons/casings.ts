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
import { boreY, ejectionTime } from "./gunModels";
import {
  maxCarry,
  maxSpin,
  portOffset,
  releaseAge,
  type Momentum,
} from "./brassMotion";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import {
  type Ejector,
  axialTime,
  clearGun,
  caseHalfLength,
  ejectionOrigin,
  exitSpeed,
} from "./kestrel";
import { WeaponMesh } from "./weaponMesh";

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

// One shared correction, keyed by the eject cue and transport sender.
// A peer can receive this after it has already predicted the release.
export type BrassBatch = {
  sender?: number;
  release?: Momentum & { position: Vector3; rotation: Quaternion };
};
const takeUp = 0.03;
const dropStart = releaseAge - 0.022;
type Launch = {
  previous: number;
  base: Matrix4;
  origin: Vector3;
  fan: Vector3;
  angular: Vector3;
  turn: Vector3;
  batch?: BrassBatch;
  releasedAt?: number;
  motion: Vector3;
};

type Casing = {
  launch?: Launch;
  guide?: Ejector;
  owner?: number;
  point: Vector3;
  velocity: Vector3;
  rotation: Quaternion;
  visible: boolean;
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
  private readonly gravity = new Vector3();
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
    guide?: Ejector,
    angularVelocity?: [number, number, number],
    batch?: BrassBatch,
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
    const point = muzzle.clone();
    const rotation = new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(right, up, forward.clone().negate()),
    );
    const motion = new Vector3();
    if (shooterVelocity) motion.fromArray(shooterVelocity);
    if (!(motion.lengthSq() <= (maxCarry + 1e-6) ** 2)) motion.setScalar(0);
    const angular = new Vector3();
    if (angularVelocity) angular.fromArray(angularVelocity);
    if (!(angular.lengthSq() <= (maxSpin + 1e-6) ** 2)) angular.setScalar(0);
    const velocity = new Vector3();
    let launch: Launch | undefined;
    if (rimmed) {
      const fan = new Vector3();
      const origin = ejectionOrigin(slot, fan);
      seed = Math.imul(seed ^ (seed >>> 16), 0x9e3779b1);
      // With the wrist rolled, the two upper chambers point towards
      // local (-X,+Y). Shorten their arc and scale tip speed with it.
      const upper = fan.y - fan.x > 0.8;
      const radial = (0.075 + random() * 0.15) * (upper ? 0.43 : 1);
      fan.multiplyScalar(radial);
      // Drift out past the open side. The rolled gun's local -X points
      // partly upwards, so balance it with -Y. Very little rear travel.
      fan.x -= 0.51;
      fan.y -= 0.315;
      fan.z = -0.008 + random() * 0.095;
      launch = {
        previous: 0,
        origin,
        fan,
        angular,
        motion,
        batch,
        turn: new Vector3(
          random() - 0.5,
          random() - 0.5,
          (random() - 0.5) * 0.48,
        )
          .normalize()
          .multiplyScalar(
            (radial / (2 * caseHalfLength)) * (0.68 + 0.31 * random()),
          ),
        base: new Matrix4()
          .makeRotationFromQuaternion(rotation)
          .setPosition(point),
      };
    } else {
      // The B-36 event already contains the port at the rear stroke.
      if (!rifle) {
        const port = portOffset(weapon, this.delta);
        point
          .addScaledVector(forward, WEAPONS[weapon].muzzleZ - port.z)
          .addScaledVector(right, port.x)
          .addScaledVector(up, port.y - boreY);
        if (pistol) {
          time += ejectionTime;
          point.addScaledVector(motion, ejectionTime);
        }
      }
      velocity
        .copy(right)
        .multiplyScalar(1.9 + random() * 0.95)
        .addScaledVector(forward, -0.7 + random() * 0.55);
      const lift = 1.15 + random() * 0.65;
      if (pistol || rifle) velocity.addScaledVector(up, lift);
      else velocity.y = lift;
      velocity.add(motion);
    }
    const pitch = (rifle ? 0.88 : 1.26) + random() * 0.16;
    const tumble = new Vector3();
    if (!rimmed) {
      tumble
        .set(random() - 0.5, 1, random() - 0.5)
        .normalize()
        .multiplyScalar(33 + random() * 24);
      // The integrator postmultiplies, so store the inherited spin in
      // case coordinates. Keep the seeded ejection torque independent.
      tumble.addScaledVector(
        angular.applyQuaternion(this.spin.copy(rotation).invert()),
        0.55,
      );
    }
    const spin = tumble.length();
    if (this.active.length >= casingCapacity) this.active.shift();
    this.active.push({
      point,
      launch,
      guide: rimmed ? guide : undefined,
      owner: guide?.owner,
      velocity,
      rotation,
      rifle,
      rimmed,
      time,
      until: time,
      // The two automatics have always simulated only the clinks.
      visible: pistol || rifle || rimmed,
      expires: time + (pistol || rifle || rimmed ? 6 : 2),
      pitch,
      tumble: tumble.normalize(),
      spin,
      contacts: 0,
      resting: false,
    });
  }

  // Draw in the moving cylinder's coordinates, then seed the existing
  // ballistic integrator with the endpoint and derivative of this path.
  private extract(casing: Casing, launch: Launch, now: number) {
    const { base, origin, fan, turn, motion, angular } = launch;
    const release = launch.batch?.release;
    const guide = casing.guide;
    let age = now - casing.time;
    const predicted = launch.releasedAt;
    if (predicted !== undefined) {
      if (casing.contacts || now - predicted > 0.3) {
        casing.launch = undefined;
        return true;
      }
      if (!release) return true;
      age = releaseAge + now - predicted;
    }
    const tracking =
      predicted === undefined &&
      guide &&
      guide.owner === casing.owner &&
      Number.isFinite(guide.age);
    if (tracking) {
      age = guide.age;
      if (age < -1e-6) return false;
      guide.group.updateWorldMatrix(true, false);
      const current = guide.group.matrixWorld;
      if (age > releaseAge) {
        // A draw can straddle release. Interpolate back to the crossing
        // rather than adding the holder's travel twice for this frame.
        const u = (releaseAge - launch.previous) / (age - launch.previous);
        this.delta
          .setFromMatrixPosition(base)
          .lerp(this.gravity.setFromMatrixPosition(current), u);
        this.spin
          .setFromRotationMatrix(base)
          .slerp(this.transform.quaternion.setFromRotationMatrix(current), u);
        base.makeRotationFromQuaternion(this.spin).setPosition(this.delta);
      } else {
        base.copy(current);
        launch.previous = age;
      }
    }
    const leaving = age >= releaseAge - 1e-8;
    if (leaving && release) {
      base
        .makeRotationFromQuaternion(release.rotation)
        .setPosition(release.position);
      motion.fromArray(release.shooterVelocity);
      angular.fromArray(release.angularVelocity);
    }
    // Integrate the axial-to-outward transition. Each adjacent centre
    // gains half its radial displacement along their common chord.
    // Limit each tip to that gain (sin a <= a) until the cases part.
    const t = leaving ? releaseAge : Math.max(0, age);
    const free = Math.max(0, t - axialTime);
    const loose =
      free < takeUp ? (free * free) / (2 * takeUp) : free - takeUp / 2;
    const p = this.transform.position,
      q = this.transform.quaternion;
    q.setFromRotationMatrix(base);
    p.copy(origin).addScaledVector(fan, loose);
    p.z += exitSpeed * (t - loose);
    p.applyQuaternion(q);
    const fall = Math.max(0, t - dropStart);
    if (leaving) {
      casing.velocity
        .copy(fan)
        .applyQuaternion(q)
        .add(motion)
        .add(this.delta.crossVectors(angular, p));
      casing.velocity.y += GRAVITY * fall;
    }
    p.add(this.delta.setFromMatrixPosition(base));
    if (!tracking && !(release && leaving))
      p.addScaledVector(motion, t - launch.previous);
    p.y += 0.5 * GRAVITY * fall * fall;
    q.multiply(
      this.spin.setFromAxisAngle(
        this.delta.copy(turn).normalize(),
        turn.length() * loose,
      ),
    );
    if (leaving) {
      casing.point.copy(p);
      casing.rotation.copy(q);
      casing.tumble
        .copy(turn)
        .addScaledVector(
          this.delta.copy(angular).applyQuaternion(this.spin.copy(q).invert()),
          0.55,
        );
      casing.spin = casing.tumble.length();
      casing.tumble.normalize();
      casing.time = casing.until = launch.releasedAt = now - (age - releaseAge);
      casing.normal = undefined;
      if (release || !launch.batch) casing.launch = undefined;
    }
    return true;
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
        rotation.setFromUnitVectors(axis, velocity.normalize());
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
      if (casing.launch && !this.extract(casing, casing.launch, now)) continue;
      const guided = casing.launch && casing.launch.releasedAt === undefined;
      while (!guided && !casing.resting && casing.time < now) {
        if (casing.until <= casing.time) this.sweep(casing);
        if (now < casing.until) break;
        const dt = casing.until - casing.time;
        flightPosition(point, velocity, dt, point);
        velocity.y += GRAVITY * dt;
        rotation.multiply(this.spin.setFromAxisAngle(tumble, casing.spin * dt));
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
      if (!casing.visible && casing.resting) this.active.splice(i, 1);
      const brass = casing.rimmed ? rimmed : regular;
      if (!brass || !casing.visible) continue;
      const { transform } = this;
      if (!guided) {
        const dt = casing.resting ? 0 : now - casing.time;
        flightPosition(point, velocity, dt, transform.position);
        transform.quaternion
          .copy(rotation)
          .multiply(this.spin.setFromAxisAngle(tumble, casing.spin * dt));
        if (
          casing.guide &&
          casing.guide.owner === casing.owner &&
          !casing.resting
        )
          clearGun(transform.position, casing.guide);
      }
      if (casing.rifle) transform.scale.set(1.3, 1.3, 2.4);
      else transform.scale.setScalar(1);
      if (casing.rimmed) transform.translateZ(caseHalfLength);
      transform.updateMatrix();
      brass.setMatrixAt(brass.count++, transform.matrix);
    }
    if (regular?.count) regular.instanceMatrix.needsUpdate = true;
    if (rimmed?.count) rimmed.instanceMatrix.needsUpdate = true;
  }
}
