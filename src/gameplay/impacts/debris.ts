import type Rapier from "@dimforge/rapier3d-compat";
import { useRapier } from "@react-three/rapier";
import { useLayoutEffect, useState } from "react";
import {
  BatchedMesh,
  Group,
  Object3D,
  Points,
  Quaternion,
  Vector2,
  Vector3,
  type Texture,
} from "three";
import { DEBRIS_COLLISION_GROUPS } from "@/constants/physics";
import { usePhysicsAnimation } from "@/engine/physics/usePhysicsAnimation";
import { randomStream } from "@/world/summit/architecture/geometry";
import {
  ceramicDisc,
  ceramicGeometry,
  ceramicMaterial,
  fracture,
} from "./ceramic";
import { CeramicParticles } from "./ceramicParticles";
import type { Contact } from "@/world/summit/plates";

const lifetime = 5;
const up = new Vector3(0, 1, 0);
interface Strike {
  point: Vector3;
  contact?: Contact;
  angle?: number;
  velocity?: Vector3;
  spin?: number;
}
interface Chip {
  body: Rapier.RigidBody;
  hull: Float32Array;
  position: Vector3;
  previous: Vector3;
  rotation: Quaternion;
  before: Quaternion;
}
interface Burst {
  age: number;
  quiet: number;
  mesh: BatchedMesh;
  chips: Chip[];
}

const localUp = new Vector3(),
  inverse = new Quaternion();
// A thin, spinning edge can cross the entire thickness of a shard in
// one substep. Project its lowest corner back onto the range deck (y=0)
// before the next solve can turn that penetration into a large rebound.
function deckContact(p: Chip) {
  if (p.position.y > 1) return;
  const { body, hull } = p;
  inverse.copy(p.rotation).invert();
  localUp.copy(up).applyQuaternion(inverse);

  let height = 0;
  for (let i = 0; i < hull.length; i += 3)
    height = Math.max(
      height,
      -(
        localUp.x * hull[i] +
        localUp.y * hull[i + 1] +
        localUp.z * hull[i + 2]
      ),
    );
  if (p.position.y > height + 0.004) return;
  const v = body.linvel();
  if (p.position.y < height - 0.001) {
    p.position.y = height - 0.0008;
    body.setTranslation(p.position, false);
  }
  const w = body.angvel();
  const spin = Math.hypot(w.x, w.y, w.z);
  // The long range deck can rock a flat chip from edge to edge. Sleep it
  // once it lies flush at low speed. A later impact can still wake it.
  if (
    Math.abs(localUp.z) > 0.998 &&
    Math.hypot(v.x, v.y, v.z) < 0.2 &&
    spin < 1.5
  ) {
    body.sleep();
    return;
  }
  // Bound residual lift and end-over-end spin after the inelastic impact.
  if (v.y < -2 || v.y > 0.25) {
    v.y = Math.min(0.25, Math.max(0, v.y));
    body.setLinvel(v, false);
  }
  body.setAngularDamping(7);
  if (spin > 4) {
    const factor = 4 / spin;
    body.setAngvel(
      { x: w.x * factor, y: w.y * factor, z: w.z * factor },
      false,
    );
  }
}

class Debris {
  readonly group = new Group();
  readonly face;
  readonly material;
  private particles = new CeramicParticles();
  private bursts: Burst[] = [];
  private pose = new Object3D();
  private radius: number;
  private thickness: number;

  constructor(
    radius: number,
    thickness: number,
    ink: Texture,
    environment?: Texture,
  ) {
    this.radius = radius;
    this.thickness = thickness;
    this.material = ceramicMaterial(ink, environment);
    this.face = ceramicDisc(radius, thickness);
    this.group.add(this.particles.flakes, this.particles.dust);
  }

  // The first broken target uses a different shader from the intact faces.
  // Warm it and the impact powder without creating a live debris burst.
  prewarm() {
    const group = new Group();
    group.position.y = -10000;
    const { dust } = this.particles;
    const powder = new Points(dust.geometry, dust.material);
    const batch = new BatchedMesh(
      1,
      this.face.attributes.position.count,
      this.face.index!.count,
      this.material,
    );
    batch.perObjectFrustumCulled = false;
    batch.addInstance(batch.addGeometry(this.face));
    batch.frustumCulled = powder.frustumCulled = false;
    batch.onAfterRender = () => {
      batch.removeFromParent();
      batch.dispose();
    };
    powder.onAfterRender = () => group.removeFromParent();
    group.add(batch, powder);
    this.group.add(group);
    return () => {
      group.removeFromParent();
      if (batch.parent) batch.dispose();
    };
  }

  strike(
    rapier: typeof Rapier,
    world: Rapier.World,
    strike: Strike,
    broken: boolean,
  ) {
    const { point, angle = 0, contact, velocity, spin = 0 } = strike;
    const { radius, thickness } = this;
    const hit = new Vector2();
    if (contact && Number.isFinite(contact.x) && Number.isFinite(contact.y))
      hit.set(contact.x, contact.y).clampLength(0, radius);
    const rotation = new Quaternion().setFromAxisAngle(up, angle);
    const origin = new Vector3(hit.x, hit.y, 0)
      .applyQuaternion(rotation)
      .add(point);
    // Reconstruct the same break on peers from the millimetre impact location.
    const random = randomStream(
      Math.round(origin.x * 1000) ^
        Math.imul(Math.round(origin.y * 1000), 131) ^
        Math.imul(Math.round(origin.z * 1000), 8191),
    );
    const incoming = contact?.incoming;
    const shot =
      Array.isArray(incoming) &&
      incoming.length === 3 &&
      incoming.every(Number.isFinite)
        ? new Vector3(...incoming).normalize()
        : undefined;
    this.particles.emit(origin, rotation, random, broken, shot);
    if (!broken) return;

    const cells = fracture(radius, hit, random).map((cell) => ({
      ...cell,
      geometry: ceramicGeometry(radius, thickness, cell.polygon, cell.center),
    }));
    // Older peers sent only a direction. Use a pistol-sized impulse there.
    const strength = contact?.impulse ?? 6;
    const impulse =
      shot?.lengthSq() && Number.isFinite(strength)
        ? Math.max(0, Math.min(strength, 15))
        : 0;
    const radialSpeed = Math.sqrt(impulse);
    // Split one round between the pieces meeting at the crack junction.
    const count = cells.filter((cell) => cell.atHit).length;
    const share = count ? impulse / count : 0;
    // Each burst owns its geometry for the full five seconds, including
    // when the entire target bank goes down in quick succession.
    const vertexCount = cells.reduce(
      (n, cell) => n + cell.geometry.attributes.position.count,
      0,
    );
    const mesh = new BatchedMesh(cells.length, vertexCount, 0, this.material);
    mesh.frustumCulled = false;
    mesh.sortObjects = false;
    mesh.visible = false;
    const chips: Chip[] = [];
    for (const { polygon, center, area, geometry, atHit } of cells) {
      const hull = [];
      // A tapered fracture edge keeps a shard from balancing upright.
      for (const p of polygon) {
        const x = p.x - center.x,
          y = p.y - center.y;
        hull.push(
          x,
          y,
          0,
          x * 0.98,
          y * 0.98,
          -thickness / 2,
          x * 0.98,
          y * 0.98,
          thickness / 2,
        );
      }
      const vertices = new Float32Array(hull);
      const collider = rapier.ColliderDesc.convexHull(vertices);
      if (!collider) continue;
      mesh.addInstance(mesh.addGeometry(geometry));
      const position = new Vector3(center.x, center.y, -thickness / 2)
        .applyQuaternion(rotation)
        .add(point);
      const delta = center.clone().sub(hit);
      // Stronger rounds also open the cracks faster in the plane of the
      // face. This extra spread falls off quickly outside the strike.
      const energy =
        1 /
        (1 + (2.5 * delta.length()) / radius + (9 * area) / (radius * radius));
      const spread = delta
        .normalize()
        .multiplyScalar(energy * (1.5 + 2 * random() + energy * radialSpeed));
      const normal = -energy * (1.3 + 2.6 * random());
      const launch = new Vector3(
        spread.x,
        spread.y,
        normal - spin * center.x,
      ).applyQuaternion(rotation);
      if (velocity) launch.add(velocity);
      const tumble = 4 + 15 * energy;
      const angular = new Vector3(
        (random() - 0.5) * tumble,
        spin + (random() - 0.5) * tumble,
        (random() - 0.5) * tumble,
      ).applyQuaternion(rotation);
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic()
          .setTranslation(position.x, position.y, position.z)
          .setRotation(rotation)
          .setLinvel(launch.x, launch.y, launch.z)
          .setAngvel(angular)
          .setAngularDamping(1.65)
          .setSoftCcdPrediction(0.12),
      );
      world.createCollider(
        collider
          .setCollisionGroups(DEBRIS_COLLISION_GROUPS)
          .setDensity(2200)
          .setFriction(0.84)
          .setRestitution(0.025)
          .setRestitutionCombineRule(rapier.CoefficientCombineRule.Min),
        body,
      );
      if (atHit && shot && share > 0) {
        // Apply at the world-space strike after Rapier knows the shard's
        // mass and inertia. Limit the kick and spin of thin rim slivers.
        const kick = shot
          .clone()
          .multiplyScalar(Math.min(share, body.mass() * 9));
        body.applyImpulseAtPoint(kick, origin, true);
        const turn = new Vector3().copy(body.angvel()).sub(angular);
        body.setAngvel(turn.clampLength(0, 32).add(angular), false);
      }
      chips.push({
        body,
        hull: vertices,
        position,
        previous: position.clone(),
        before: rotation.clone(),
        rotation: rotation.clone(),
      });
    }
    this.group.add(mesh);
    this.bursts.push({ mesh, chips, age: 0, quiet: 0 });
  }

  private remove(index: number, world: Rapier.World) {
    const [{ mesh, chips }] = this.bursts.splice(index, 1);
    for (const p of chips) world.removeRigidBody(p.body);
    mesh.removeFromParent();
    mesh.dispose();
  }

  step(dt: number, world: Rapier.World) {
    let moving = this.particles.step(dt);
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.age += dt;
      if (burst.age >= lifetime - 1e-8) {
        this.remove(i, world);
        continue;
      }
      if (!burst.chips.length) continue;
      moving = true;
      let still = true;
      for (const p of burst.chips) {
        p.previous.copy(p.position);
        p.before.copy(p.rotation);
        p.position.copy(p.body.translation());
        p.rotation.copy(p.body.rotation());
        if (!p.body.isSleeping()) deckContact(p);
        // Thick pieces can rock in a shallow stack after landing. Allow a
        // fraction of their depth in residual motion once they're on deck.
        const settled = burst.age > 2 && p.position.y < 3 * this.thickness;
        const tolerance = settled ? 0.2 * this.thickness : 0.005;
        if (
          p.position.distanceToSquared(p.previous) > tolerance ** 2 ||
          Math.abs(p.rotation.dot(p.before)) < (settled ? 0.9995 : 0.9998)
        )
          still = false;
      }
      // Release the bodies together once the pile is stable so supporting
      // pieces don't disappear from under neighbours that are still moving.
      burst.quiet = still ? burst.quiet + dt : 0;
      if (burst.quiet > 0.12) {
        // A slow frame can run several ticks before the next draw.
        // Freeze the final pose, not the previous frame's airborne pose.
        this.drawBurst(burst, 1);
        for (const p of burst.chips) world.removeRigidBody(p.body);
        burst.chips.length = 0;
      }
    }
    return moving;
  }
  private drawBurst({ mesh, chips }: Burst, alpha: number) {
    mesh.visible = true;
    for (const [i, p] of chips.entries()) {
      const pose = this.pose;
      pose.position.lerpVectors(p.previous, p.position, alpha);
      pose.quaternion.slerpQuaternions(p.before, p.rotation, alpha);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    }
  }
  draw(alpha: number) {
    this.particles.draw();
    for (const burst of this.bursts)
      if (burst.chips.length) this.drawBurst(burst, alpha);
  }
  dispose(world: Rapier.World) {
    while (this.bursts.length) this.remove(0, world);
    this.particles.dispose();
    this.face.dispose();
    this.material.map!.dispose();
    this.material.roughnessMap!.dispose();
    this.material.dispose();
  }
}

export function useCeramic(
  radius: number,
  thickness: number,
  ink: () => Texture,
  environment?: Texture,
) {
  const { rapier, world } = useRapier();
  const [debris] = useState(
    () => new Debris(radius, thickness, ink(), environment),
  );
  useLayoutEffect(() => debris.prewarm(), [debris]);
  useLayoutEffect(() => () => debris.dispose(world), [debris, world]);
  usePhysicsAnimation(
    (dt) => debris.step(dt, world),
    (alpha) => debris.draw(alpha),
  );
  return {
    face: debris.face,
    material: debris.material,
    group: debris.group,
    strike: (strike: Strike, broken = true) =>
      debris.strike(rapier, world, strike, broken),
  };
}
