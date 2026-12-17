import type Rapier from "@dimforge/rapier3d-compat";
import {
  Color,
  Object3D,
  Quaternion,
  Vector3,
  type InstancedMesh,
} from "three";
import { TARGET_RADIUS } from "@/constants/range";
import { DEBRIS_COLLISION_GROUPS } from "@/constants/physics";
import { randomStream } from "./geometry";
import { PLATE_SIZE, type Plate } from "./plates";
import { signal } from "./markings";

const width = PLATE_SIZE / 3;
const ceramic = new Color("#fafbff"),
  ink = new Color(signal.orange);
const axis = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
const lifetime = 2.4;

function chip(rapier: typeof Rapier, world: Rapier.World, disc: boolean) {
  const half = disc ? 0.2 : width * 0.465;
  const body = world.createRigidBody(
    rapier.RigidBodyDesc.dynamic().setAngularDamping(1.5),
  );
  world.createCollider(
    rapier.ColliderDesc.cuboid(half, half, disc ? 0.032 : 0.021)
      .setCollisionGroups(DEBRIS_COLLISION_GROUPS)
      .setFriction(0.65)
      .setRestitution(0.36),
    body,
  );
  return {
    body,
    previous: new Vector3(),
    position: new Vector3(),
    before: new Quaternion(),
    rotation: new Quaternion(),
    remaining: 0,
  };
}

// Three bursts at most. New hits recycle the oldest bodies, even during a
// chain reaction. Only static scenery can touch these client-local chips.
export const CHIP_LIMIT = 27;
export class Debris {
  private chips: ReturnType<typeof chip>[] = [];
  private cursor = 0;
  private pose = new Object3D();
  private disc: boolean;
  constructor(shape: "tile" | "disc" = "tile") {
    this.disc = shape === "disc";
  }
  burst(rapier: typeof Rapier, world: Rapier.World, plate: Plate, angle = 0) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const [x, y, z] = plate.face;
    const offset = this.disc ? 0.64 * TARGET_RADIUS : width;
    const spin = new Quaternion();
    const random = randomStream(73 + plate.id);
    for (let i = 0; i < 9; i++) {
      const part = (this.chips[this.cursor] ??= chip(rapier, world, this.disc));
      this.cursor = (this.cursor + 1) % CHIP_LIMIT;
      const phi = (i * Math.PI * 2) / 9;
      const u = this.disc ? Math.cos(phi) : (i % 3) - 1,
        v = this.disc ? Math.sin(phi) : Math.floor(i / 3) - 1;
      part.position.set(
        x + 0.08 * s + u * offset * c,
        y + v * offset,
        z + 0.08 * c - u * offset * s,
      );
      part.rotation.setFromAxisAngle(axis, angle);
      if (this.disc)
        part.rotation.multiply(spin.setFromAxisAngle(forward, phi));
      part.previous.copy(part.position);
      part.before.copy(part.rotation);
      const body = part.body;
      body.setEnabled(true);
      body.setTranslation(part.position, true);
      body.setRotation(part.rotation, true);
      const push = 1.3 + random() * 2.7;
      const lateral = 1.4 * u + random() - 0.5;
      body.setLinvel(
        {
          x: push * s + lateral * c,
          y: 1.6 * v + random() * 2,
          z: push * c - lateral * s,
        },
        true,
      );
      body.setAngvel(
        { x: random() * 22 - 11, y: random() * 16 - 8, z: random() * 24 - 12 },
        true,
      );
      part.remaining = lifetime;
    }
  }

  step(dt: number, world: Rapier.World) {
    let moving = false;
    for (const p of this.chips) {
      if (p.remaining <= 0) continue;
      p.remaining -= dt;
      if (p.remaining <= 0) {
        p.body.setEnabled(false);
        continue;
      }
      moving = true;
      p.previous.copy(p.position);
      p.before.copy(p.rotation);
      p.position.copy(p.body.translation());
      p.rotation.copy(p.body.rotation());
    }
    // Fiber snapshots even disabled bodies on every physics step. Release
    // the pool once the last burst settles, so idle rooms pay no ongoing cost.
    if (!moving && this.chips.length) this.dispose(world);
    return moving;
  }
  draw(mesh: InstancedMesh, alpha: number) {
    let n = 0;
    for (const [i, p] of this.chips.entries()) {
      if (p.remaining <= 0) continue;
      const pose = this.pose;
      pose.position.lerpVectors(p.previous, p.position, alpha);
      pose.quaternion.slerpQuaternions(p.before, p.rotation, alpha);
      const scale = Math.min(1, p.remaining * 4);
      if (this.disc) pose.scale.setScalar(scale);
      else
        pose.scale.set(width * 0.94, width * 0.94, 0.042).multiplyScalar(scale);
      pose.updateMatrix();
      mesh.setMatrixAt(n, pose.matrix);
      if (!this.disc) mesh.setColorAt(n, i % 2 ? ink : ceramic);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  dispose(world: Rapier.World) {
    for (const p of this.chips) world.removeRigidBody(p.body);
    this.chips.length = this.cursor = 0;
  }
}
