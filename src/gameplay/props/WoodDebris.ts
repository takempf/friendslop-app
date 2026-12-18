import type Rapier from "@dimforge/rapier3d-compat";
import {
  BatchedMesh,
  ConeGeometry,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { DEBRIS_COLLISION_GROUPS, GRAVITY } from "@/constants/physics";
import { type Buoyancy, float } from "./buoyancy";
import type { Sheet } from "./crate";
import { fractureSheet } from "./woodFracture";
import { veneerTexture } from "./veneer";

interface Fragment {
  body: Rapier.RigidBody;
  wood: Buoyancy;
  sleeping: boolean;
  position: Vector3;
  previous: Vector3;
  rotation: Quaternion;
  before: Quaternion;
}
interface Burst {
  id: number;
  age: number;
  boards: BatchedMesh;
  parts: Fragment[];
  flakes: InstancedMesh;
  hit: Vector3;
  spray: Vector3[];
}
const pose = new Object3D();
const lifetime = 5;

/** Local debris follows the same fixed clock as the intact props. Only
 * the break needs replication, never the individual boards or splinters. */
export class WoodDebris {
  readonly group = new Group();
  readonly veneer = veneerTexture();
  moving = false;
  private bursts: Burst[] = [];
  private material = new MeshStandardMaterial({
    vertexColors: true,
    map: this.veneer,
    roughness: 0.84,
  });
  private fiber = new ConeGeometry(0.006, 0.105, 3);
  private sapwood = new MeshStandardMaterial({
    color: 0xffce89,
    roughness: 0.92,
  });
  private rapier: typeof Rapier;
  private world: Rapier.World;
  constructor(rapier: typeof Rapier, world: Rapier.World) {
    this.rapier = rapier;
    this.world = world;
  }

  break(
    id: number,
    source: Rapier.RigidBody,
    face: Sheet,
    totalMass: number,
    localHit: Vector3,
    localDirection: Vector3,
    strength: number,
  ) {
    const r = this.rapier;
    const origin = new Vector3().copy(source.translation());
    const orientation = new Quaternion().copy(source.rotation());
    const hit = localHit.clone().applyQuaternion(orientation).add(origin);
    const shot = localDirection
      .clone()
      .normalize()
      .applyQuaternion(orientation);
    const { pieces, normal, random } = fractureSheet(
      face,
      localHit,
      face.solid ? id : 0,
    );
    const volume = pieces.reduce((sum, p) => sum + p.volume, 0);
    const vertices = pieces.reduce(
      (sum, p) => sum + p.geometry.attributes.position.count,
      0,
    );
    const boards = new BatchedMesh(pieces.length, vertices, 0, this.material);
    // The pieces can move far outside the initial batch bounds. Three
    // still culls individual boards against their current transforms.
    boards.frustumCulled = false;
    boards.sortObjects = false;
    boards.visible = false;
    const parts: Fragment[] = [];
    // A shot through an existing opening hits the inside of the next sheet.
    if (normal.dot(localDirection) > 0) normal.negate();
    normal.applyQuaternion(orientation);
    const spin = new Vector3().copy(source.angvel());
    const linear = source.linvel();
    const energy = Math.sqrt(Math.min(2.5, strength / 6));
    for (const piece of pieces) {
      const offset = piece.center.applyQuaternion(orientation);
      const position = offset.clone().add(origin);
      const rotation = orientation.clone().multiply(piece.rotation);
      const mass = (totalMass * piece.volume) / volume;
      const near = 1 / (1 + 12 * position.distanceToSquared(hit));
      const kick = (energy * near) / Math.sqrt(0.12 + mass);
      // Retain the moving crate's linear and tangential velocities. The
      // lightest boards nearest the strike receive most of the impulse.
      const v = new Vector3()
        .copy(source.velocityAtPoint(position))
        // The middle punches through while the edges spring back off
        // their fasteners, clearing the opening in both directions.
        .addScaledVector(shot, 1.65 * kick)
        .addScaledVector(normal, 1.8 * (1 - near) ** 2)
        .addScaledVector(offset, 0.75 + random() + kick);
      // Larger pieces tip away more slowly.
      const tumble = 2.9 + 8 * kick;
      const w = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5)
        .multiplyScalar(tumble)
        .add(spin);
      const body = this.world.createRigidBody(
        r.RigidBodyDesc.dynamic()
          .setTranslation(position.x, position.y, position.z)
          .setRotation(rotation)
          .setLinvel(v.x, v.y, v.z)
          .setAngvel(w)
          .setLinearDamping(0.19)
          .setAngularDamping(2.65)
          .setCcdEnabled(true),
      );
      const half = piece.half;
      const shape =
        r.ColliderDesc.convexHull(piece.hull) ??
        r.ColliderDesc.cuboid(half.x, half.y, half.z);
      this.world.createCollider(
        shape
          .setCollisionGroups(DEBRIS_COLLISION_GROUPS)
          .setMass(mass)
          .setFriction(0.47)
          .setRestitution(0.045)
          .setRestitutionCombineRule(r.CoefficientCombineRule.Min),
        body,
      );
      boards.addInstance(boards.addGeometry(piece.geometry));
      piece.geometry.dispose();
      parts.push({
        body,
        // A torn sheet loses the trapped air of the closed case.
        wood: { size: [2 * half.x, 2 * half.y, 2 * half.z], mass, lift: 1.65 },
        sleeping: false,
        position,
        rotation,
        previous: position.clone(),
        before: rotation.clone(),
      });
    }
    // Fine fibres eject from the entry wound. Ballistic particles keep
    // these tiny, short-lived pieces out of the contact solver.
    const spray = Array.from({ length: 18 }, () =>
      new Vector3(random() - 0.5, random() - 0.5, random() - 0.5)
        .multiplyScalar(3.8)
        .addScaledVector(normal, 1.8 + random() * 3)
        .multiplyScalar(energy)
        .add(linear),
    );
    const flakes = new InstancedMesh(this.fiber, this.sapwood, spray.length);
    flakes.visible = false;
    flakes.frustumCulled = false;
    this.group.add(boards, flakes);
    this.bursts.push({
      id,
      age: 0,
      parts,
      boards,
      flakes,
      hit,
      spray,
    });
    return hit;
  }

  step(dt: number) {
    let moving = false;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.age += dt;
      if (burst.age >= lifetime - 1e-8) {
        this.remove(i);
        continue;
      }
      if (burst.age < 0.5) moving = true;
      for (const p of burst.parts) {
        const sleeping = p.body.isSleeping();
        if (sleeping && p.sleeping) continue;
        p.sleeping = sleeping;
        moving = true;
        p.previous.copy(p.position);
        p.before.copy(p.rotation);
        p.position.copy(p.body.translation());
        p.rotation.copy(p.body.rotation());
        if (sleeping) {
          p.previous.copy(p.position);
          p.before.copy(p.rotation);
        } else float(p, p.wood, dt);
      }
    }
    this.moving = moving;
  }

  draw(alpha: number, dt: number) {
    for (const { age, parts, boards, flakes, hit, spray } of this.bursts) {
      boards.visible = true;
      pose.scale.setScalar(1);
      for (const [i, p] of parts.entries()) {
        pose.position.lerpVectors(p.previous, p.position, alpha);
        pose.quaternion.slerpQuaternions(p.before, p.rotation, alpha);
        pose.updateMatrix();
        boards.setMatrixAt(i, pose.matrix);
      }
      const t = Math.max(0, age - (1 - alpha) * dt);
      flakes.visible = t < 0.42;
      if (!flakes.visible) continue;
      for (const [i, v] of spray.entries()) {
        pose.position.copy(hit).addScaledVector(v, t);
        pose.position.y += 0.5 * GRAVITY * t * t;
        pose.rotation.set(i + t * 18, i * 3, t * 25);
        pose.scale.setScalar((0.4 + 0.15 * (i % 6)) * (1 - t / 0.42));
        pose.updateMatrix();
        flakes.setMatrixAt(i, pose.matrix);
      }
      flakes.instanceMatrix.needsUpdate = true;
    }
  }
  private remove(index: number) {
    const [{ parts, boards, flakes }] = this.bursts.splice(index, 1);
    for (const p of parts) this.world.removeRigidBody(p.body);
    this.group.remove(boards, flakes);
    boards.dispose();
    flakes.dispose();
  }
  clearFrom(start: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--)
      if (this.bursts[i].id >= start) this.remove(i);
  }
  dispose() {
    this.clearFrom(0);
    this.veneer.dispose();
    this.material.dispose();
    this.fiber.dispose();
    this.sapwood.dispose();
  }
}
