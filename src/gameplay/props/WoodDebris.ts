import { cosmeticCount } from "@/engine/rendering/effects";
import type Rapier from "@dimforge/rapier3d-compat";
import {
  Sphere,
  ConeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { DEBRIS_COLLISION_GROUPS, GRAVITY } from "@/constants/physics";
import { type Buoyancy, float } from "./buoyancy";
import { crateFaces, type Sheet } from "./crate";
import { FractureMesh } from "./FractureMesh";
import { fractureSheet, maxPieces, type BreakCause } from "./woodFracture";
import { veneerTexture } from "./veneer";

interface Fragment {
  body: Rapier.RigidBody;
  wood: Buoyancy;
  sleeping: boolean;
  settled: boolean;
  radius: number;
  position: Vector3;
  previous: Vector3;
  rotation: Quaternion;
  before: Quaternion;
}
interface Burst {
  id: number;
  age: number;
  boards: FractureMesh;
  parts: Fragment[];
  flakes: InstancedMesh;
  hit: Vector3;
  spray: Vector3[];
  sprayCount: number;
}
const pose = new Object3D();
const lifetime = 5;
const bounds = new Sphere();
const launch = new Vector3(),
  tumbleVelocity = new Vector3();
const spareBursts = 4;

/** Local debris follows the same fixed clock as the intact props. Only
 * the break needs replication, never the individual boards or splinters. */
export class WoodDebris {
  readonly group = new Group();
  readonly veneer = veneerTexture();
  moving = false;
  private bursts: Burst[] = [];
  private spare: Burst[] = [];
  private recycled: Fragment[] = [];
  private readonly description: Rapier.RigidBodyDesc;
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
    // Only detached pieces use predictive contacts. Sweeping every pair
    // of rotating slivers in a pile dominates the cost of a collapsed wall.
    this.description = rapier.RigidBodyDesc.dynamic()
      .setLinearDamping(0.19)
      .setAngularDamping(2.65)
      .setSoftCcdPrediction(0.05);
  }

  private batch(cause: BreakCause = "shot"): Burst {
    const spray = Array.from({ length: 18 }, () => new Vector3());
    const flakes = new InstancedMesh(this.fiber, this.sapwood, spray.length);
    flakes.frustumCulled = false;
    return {
      id: -1,
      age: 0,
      boards: new FractureMesh(
        this.veneer,
        cause === "blast" ? 3072 : undefined,
      ),
      parts: [],
      flakes,
      hit: new Vector3(),
      spray,
      sprayCount: 0,
    };
  }

  // A zero-count draw can skip pipeline creation. Submit a degenerate
  // triangle and a clipped fibre once with the real lights and target.
  prewarm(parent: Group) {
    const burst = this.batch();
    const { boards, flakes } = burst;
    boards.fill(fractureSheet(crateFaces[0], new Vector3()));
    boards.geometry.attributes.position.array.fill(0, 0, 9);
    boards.geometry.setDrawRange(0, 3);
    boards.frustumCulled = false;
    flakes.count = 1;
    flakes.setMatrixAt(0, new Matrix4().makeTranslation(0, -10000, 0));
    for (const mesh of [boards, flakes])
      mesh.onAfterRender = () => {
        if (burst.id === -1) mesh.removeFromParent();
      };
    parent.add(boards, flakes);
    this.spare.push(burst);
  }

  private fragment(): Fragment {
    const reused = this.recycled.pop();
    if (reused) {
      reused.body.setEnabled(true);
      reused.body.wakeUp();
      return reused;
    }
    return {
      body: this.world.createRigidBody(this.description),
      wood: { size: [0, 0, 0], mass: 0, lift: 1.65 },
      position: new Vector3(),
      previous: new Vector3(),
      rotation: new Quaternion(),
      before: new Quaternion(),
      sleeping: false,
      settled: false,
      radius: 0,
    };
  }

  break(
    id: number,
    source: Rapier.RigidBody,
    face: Sheet,
    totalMass: number,
    localHit: Vector3,
    localDirection: Vector3,
    strength: number,
    cause: BreakCause = "shot",
  ) {
    const r = this.rapier;
    const origin = new Vector3().copy(source.translation());
    const orientation = new Quaternion().copy(source.rotation());
    const burst = this.spare.pop() ?? this.batch(cause);
    burst.id = id;
    burst.age = 0;
    const { boards, flakes, parts, hit, spray } = burst;
    hit.copy(localHit).applyQuaternion(orientation).add(origin);
    const shot = localDirection
      .clone()
      .normalize()
      .applyQuaternion(orientation);
    const fracture = fractureSheet(face, localHit, id, cause);
    boards.fill(fracture);
    boards.frustumCulled = true;
    boards.visible = false;
    const { pieces, normal, random } = fracture;
    const volume = pieces.reduce((sum, p) => sum + p.volume, 0);
    // A shot through an existing opening hits the inside of the next sheet.
    if (normal.dot(localDirection) > 0) normal.negate();
    normal.applyQuaternion(orientation);
    const spin = new Vector3().copy(source.angvel());
    const linear = source.linvel();
    const energy = Math.sqrt(Math.min(2.5, strength / 6));
    for (const piece of pieces) {
      const offset = piece.center.applyQuaternion(orientation);
      const part = this.fragment();
      const { body, position, rotation, wood } = part;
      position.copy(offset).add(origin);
      rotation.multiplyQuaternions(orientation, piece.rotation);
      const mass = (totalMass * piece.volume) / volume;
      const near = 1 / (1 + 12 * position.distanceToSquared(hit));
      const kick = (energy * near) / Math.sqrt(0.12 + mass);
      // Retain the moving crate's linear and tangential velocities. The
      // lightest boards nearest the strike receive most of the impulse.
      const v = launch
        .copy(source.velocityAtPoint(position))
        // The middle punches through while the edges spring back off
        // their fasteners, clearing the opening in both directions.
        .addScaledVector(shot, 1.65 * kick)
        .addScaledVector(normal, 1.8 * (1 - near) ** 2)
        .addScaledVector(offset, 0.75 + random() + kick);
      // Larger pieces tip away more slowly.
      const tumble = 2.9 + 8 * kick;
      const w = tumbleVelocity
        .set(random() - 0.5, random() - 0.5, random() - 0.5)
        .multiplyScalar(tumble)
        .add(spin);
      body.setTranslation(position, false);
      body.setRotation(rotation, false);
      body.setLinvel(v, false);
      body.setAngvel(w, false);
      const { half, hull, inset } = piece;
      const scale = (hull ? 1 : inset) * 0.97;
      const shape =
        (hull && r.ColliderDesc.convexHull(hull)) ??
        r.ColliderDesc.cuboid(half.x * scale, half.y * scale, half.z * 0.97);
      this.world.createCollider(
        shape
          .setCollisionGroups(DEBRIS_COLLISION_GROUPS)
          .setMass(mass)
          .setFriction(0.47)
          .setRestitution(0.045)
          .setRestitutionCombineRule(r.CoefficientCombineRule.Min),
        body,
      );
      // A torn sheet loses the trapped air of the closed case.
      wood.mass = mass;
      wood.size[0] = 2 * half.x;
      wood.size[1] = 2 * half.y;
      wood.size[2] = 2 * half.z;
      part.radius = half.length();
      part.sleeping = part.settled = false;
      part.previous.copy(position);
      part.before.copy(rotation);
      parts.push(part);
    }
    // Only the fine fibres follow the reflection. The broken boards
    // still carry the impulse through the sheet.
    const reflected = shot.reflect(normal);
    burst.sprayCount = cause === "shot" ? 14 : spray.length;
    for (let i = 0; i < burst.sprayCount; i++) {
      const v = spray[i];
      v.set(random() - 0.5, random() - 0.5, random() - 0.5);
      if (cause === "shot") {
        v.multiplyScalar(0.24).add(reflected);
        v.addScaledVector(normal, -Math.min(0, v.dot(normal)));
        const reach = ((i % 4) + random()) / 4;
        v.setLength(1.6 + 6.8 * reach * reach);
      } else {
        v.multiplyScalar(3.8).addScaledVector(normal, 1.8 + random() * 3);
      }
      v.multiplyScalar(energy).add(linear);
    }
    flakes.count = burst.sprayCount;
    flakes.visible = false;
    this.group.add(boards, flakes);
    this.bursts.push(burst);
    return hit.clone();
  }

  // Read the solver state cached by step, excluding the cosmetic flakes.
  get movingFragments() {
    let count = 0;
    for (const burst of this.bursts)
      for (const part of burst.parts) if (!part.sleeping) count++;
    return count;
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
        p.settled = false;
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
    for (const { age, parts, boards, flakes, hit, spray, sprayCount } of this
      .bursts) {
      boards.visible = true;
      // Write the final resting pose once, including after catch-up ticks.
      // The body stays in Rapier so a later impact can wake it again.
      if (!parts.every((p) => p.settled)) {
        const sphere = boards.geometry.boundingSphere!;
        sphere.makeEmpty();
        pose.scale.setScalar(1);
        for (const [i, p] of parts.entries()) {
          if (!p.settled) {
            pose.position.lerpVectors(p.previous, p.position, alpha);
            pose.quaternion.slerpQuaternions(p.before, p.rotation, alpha);
            boards.poses[i].compose(pose.position, pose.quaternion, pose.scale);
            p.settled = p.sleeping;
          }
          bounds.center.setFromMatrixPosition(boards.poses[i]);
          bounds.radius = p.radius;
          sphere.union(bounds);
        }
      }
      const t = Math.max(0, age - (1 - alpha) * dt);
      flakes.count = cosmeticCount(sprayCount);
      flakes.visible = flakes.count > 0 && t < 0.42;
      if (!flakes.visible) continue;
      for (let i = 0; i < flakes.count; i++) {
        const v = spray[i];
        pose.position.copy(hit).addScaledVector(v, t);
        pose.position.y += 0.5 * GRAVITY * t * t;
        pose.rotation.set(
          i + t * (12 + 4 * (i % 5)),
          i * 3,
          t * (i % 2 ? -22 : 25),
        );
        const width = 0.45 + 0.16 * (i % 5);
        pose.scale
          .set(width, 0.4 + 0.13 * (i % 6), width)
          .multiplyScalar(1 - t / 0.42);
        pose.updateMatrix();
        flakes.setMatrixAt(i, pose.matrix);
      }
      flakes.instanceMatrix.needsUpdate = true;
    }
  }
  private remove(index: number) {
    const [burst] = this.bursts.splice(index, 1);
    const { parts, boards, flakes } = burst;
    for (const part of parts) {
      // Reuse up to one panel's worth of bodies during sustained fire.
      // Strip the old contact shape immediately. No dormant bodies remain
      // once the last burst expires or the room resets.
      if (this.bursts.length && this.recycled.length < maxPieces) {
        this.world.removeCollider(part.body.collider(0), true);
        // Removal normally updates inertia on the next step. A fragment
        // can get a new collider before that step, even on this same tick.
        part.body.recomputeMassPropertiesFromColliders();
        part.body.setEnabled(false);
        this.recycled.push(part);
      } else this.world.removeRigidBody(part.body);
    }
    if (!this.bursts.length) this.releaseBodies();
    parts.length = 0;
    this.group.remove(boards, flakes);
    if (this.spare.length < spareBursts) this.spare.push(burst);
    else {
      boards.dispose();
      flakes.dispose();
    }
  }
  private releaseBodies() {
    for (const p of this.recycled) this.world.removeRigidBody(p.body);
    this.recycled.length = 0;
  }
  clearFrom(start: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--)
      if (this.bursts[i].id >= start) this.remove(i);
    this.releaseBodies();
  }
  dispose() {
    this.clearFrom(0);
    for (const { boards, flakes } of this.spare) {
      boards.removeFromParent();
      flakes.removeFromParent();
      boards.dispose();
      flakes.dispose();
    }
    this.spare.length = 0;
    this.veneer.dispose();
    this.fiber.dispose();
    this.sapwood.dispose();
  }
}
