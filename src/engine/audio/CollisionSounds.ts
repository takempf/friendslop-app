import type { RigidBody, Vector, World } from "@dimforge/rapier3d-compat";
import {
  bodyMaterial,
  fixedSurfaces,
  type BodyMaterial,
} from "@/gameplay/impacts/impactSurface";
import type { Position } from "./RoomAcoustics";

const bumps = [
  "clatter",
  "drum",
  "metal",
  "padded",
  "splash",
  "stone",
  "timber",
  "tink",
] as const;
export type Bump = (typeof bumps)[number];
type Play = (
  at: Position,
  sound: Bump,
  intensity: number,
  pitch: number,
  gun: boolean,
) => void;

export function isBump(value: unknown): value is Bump {
  return bumps.some((clip) => clip === value);
}

// Select one sound for the pair regardless of which body Rapier visits first.
export function bumpSound(a: BodyMaterial, b: BodyMaterial): Bump {
  if (a === "soft" || b === "soft") return "padded";
  if (a === "glass" || b === "glass") return "tink";
  if (a === "drum" || b === "drum") return "drum";
  if (a === "gun" || b === "gun") return "clatter";
  if (a === "plywood" || b === "plywood") return "timber";
  if (a === "steel" || b === "steel") return "metal";
  if (a === "player" || b === "player") return "padded";
  return "stone";
}

/** Listen to completed solves, including contacts that end before the next
 * display frame. No per-collider listeners to rebuild when crates split. */
export class CollisionSounds {
  private readonly previous = new WeakMap<RigidBody, Vector>();
  private readonly quietUntil = new WeakMap<RigidBody, number>();
  private time = 0;

  step(world: World, listener: Vector, dt: number, play: Play) {
    this.time += dt;
    let emitted = 0;
    world.forEachActiveRigidBody((body) => {
      const material = bodyMaterial(body);
      // Basketball audio already follows its owner. Small chips and splinters
      // share the break sound instead of emitting hundreds of tiny contacts.
      if (!material || material === "ball" || !body.isDynamic()) return;
      const v = body.linvel();
      const last = this.previous.get(body);
      this.previous.set(body, v);
      if (emitted >= 4 || this.time < (this.quietUntil.get(body) ?? 0)) return;
      // Gravity changes velocity by 0.16 m/s per tick. Ignore steady sliding,
      // resting stacks and sustained player pressure against walls.
      if (
        last &&
        (v.x - last.x) ** 2 + (v.y - last.y) ** 2 + (v.z - last.z) ** 2 <
          0.5 ** 2
      )
        return;
      const pos = body.translation();
      if (
        (pos.x - listener.x) ** 2 +
          (pos.y - listener.y) ** 2 +
          (pos.z - listener.z) ** 2 >
        35 ** 2
      )
        return;
      let strongest = 0;
      let point: Vector | undefined;
      let partner: RigidBody | null = null;
      let sound: Bump = "stone";
      let mass = 0;
      let gun = false;
      for (let i = 0; i < body.numColliders(); i++) {
        const collider = body.collider(i);
        world.contactPairsWith(collider, (other) => {
          const second = other.parent();
          const otherMaterial = bodyMaterial(second);
          if (
            otherMaterial === "ball" ||
            (otherMaterial === "gun" && second?.isKinematic()) ||
            (second && this.time < (this.quietUntil.get(second) ?? 0))
          )
            return;
          world.contactPair(collider, other, (manifold, flipped) => {
            if (!manifold.numSolverContacts()) return;
            // A jump landing on the scenery is silent. Props still sound
            // when they strike the player or the same floor.
            if (
              material === "player" &&
              !second?.isDynamic() &&
              (flipped ? 1 : -1) * manifold.normal().y > 0.5
            )
              return;
            let impulse = 0;
            for (let j = 0; j < manifold.numContacts(); j++)
              impulse += manifold.contactImpulse(j);
            // Impulse divided by effective mass estimates normal impact speed.
            const inverse =
              body.invMass() + (second?.isDynamic() ? second.invMass() : 0);
            const speed = impulse * inverse;
            if (speed < 0.72 || speed <= strongest) return;
            strongest = speed;
            mass = 1 / inverse;
            gun = material === "gun" || otherMaterial === "gun";
            point = manifold.solverContactPoint(0);
            partner = second;
            sound = bumpSound(
              material,
              otherMaterial ?? fixedSurfaces.get(other) ?? "concrete",
            );
          });
        });
      }
      if (!point) return;
      // One contact per moving body, including compound colliders and both
      // sides of a prop pair. A room's shared floor never goes on cooldown.
      const mute = (moving: RigidBody | null) => {
        if (moving?.isDynamic()) this.quietUntil.set(moving, this.time + 0.09);
      };
      mute(body);
      mute(partner);
      const intensity = Math.min(
        1,
        (strongest - 0.4) * 0.16 * Math.min(1.6, mass ** 0.16),
      );
      const pitch =
        Math.max(0.76, 1.07 - Math.log1p(mass) * 0.08) + Math.random() * 0.07;
      play([point.x, point.y, point.z], sound, intensity, pitch, gun);
      emitted++;
    });
  }
}
