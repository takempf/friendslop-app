import type { Ray, World } from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { GRAVITY, GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { WEAPONS, type WeaponId } from "./weapons";

type Casing = {
  point: Vector3;
  velocity: Vector3;
  pitch: number;
  time: number;
  expires: number;
  contacts: number;
};
type Clink = (
  position: [number, number, number],
  speed: number,
  pitch: number,
) => void;
const step = 1 / 60;

// A swept point is sufficient for a casing's audible contacts. No replicated
// bodies, and no dependence on the listener's position or current heading.
export class Casings {
  private readonly world: World;
  private readonly ray: Ray;
  private readonly active: Casing[] = [];
  private readonly delta = new Vector3();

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
  ) {
    const forward = flight.clone().normalize();
    const right = new Vector3(-forward.z, 0, forward.x).normalize();
    if (!right.lengthSq()) return;
    // Seed the ejection from the shared shot so peers hear the same trajectory.
    let seed = 0;
    for (let i = 0; i < id.length; i++)
      seed = Math.imul(seed, 31) + id.charCodeAt(i);
    const random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const point = muzzle
      .clone()
      .addScaledVector(forward, WEAPONS[weapon].muzzleZ + 0.05)
      .addScaledVector(right, 0.035);
    const velocity = right
      .multiplyScalar(1.9 + random() * 0.95)
      .addScaledVector(forward, -0.7 + random() * 0.55);
    velocity.y = 1.15 + random() * 0.65;
    if (this.active.length >= 48) this.active.shift();
    this.active.push({
      point,
      velocity,
      time,
      expires: time + 2,
      pitch: 1.26 + random() * 0.16,
      contacts: 0,
    });
  }

  advance(now: number, clink: Clink) {
    const { ray, delta } = this;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const casing = this.active[i];
      const { point, velocity } = casing;
      while (
        casing.time + step <= now &&
        now < casing.expires &&
        casing.contacts < 3
      ) {
        casing.time += step;
        delta.copy(velocity).multiplyScalar(step);
        delta.y += (GRAVITY * step * step) / 2;
        velocity.y += GRAVITY * step;
        // Rapier accepts a non-unit direction. One ray unit sweeps this step.
        ray.origin = point;
        ray.dir = delta;
        const hit = this.world.castRayAndGetNormal(
          ray,
          1,
          false,
          undefined,
          GROUND_RAY_COLLISION_GROUPS,
        );
        if (!hit) {
          point.add(delta);
          continue;
        }
        const normal = hit.normal;
        const speed = -velocity.dot(normal);
        point
          .addScaledVector(delta, hit.timeOfImpact)
          .addScaledVector(normal, 0.006);
        if (speed < 0.45) {
          casing.contacts = 3;
          break;
        }
        if (now - casing.time < 0.1)
          clink(point.toArray(), speed, casing.pitch);
        // Tangential friction and low restitution rapidly bleed off energy.
        velocity
          .addScaledVector(normal, speed)
          .multiplyScalar(0.58)
          .addScaledVector(normal, 0.34 * speed);
        casing.contacts++;
      }
      if (now >= casing.expires || casing.contacts >= 3)
        this.active.splice(i, 1);
    }
  }
}
