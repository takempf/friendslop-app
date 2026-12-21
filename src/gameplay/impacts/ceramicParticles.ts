import { cosmeticCount } from "@/engine/rendering/effects";
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  IcosahedronGeometry,
  InstancedMesh,
  LinearFilter,
  MeshBasicMaterial,
  Object3D,
  Points,
  PointsMaterial,
  Vector3,
  Quaternion,
} from "three";
import { GRAVITY } from "@/constants/physics";

const capacity = 384;
const forward = new Vector3(0, 0, 1);
function powderMap() {
  const data = new Uint8Array(32 * 32 * 4);
  for (let i = 0; i < 1024; i++) {
    const r = Math.hypot((i % 32) - 15.5, Math.floor(i / 32) - 15.5) / 16;
    data[i * 4 + 1] = 255 * Math.max(0, 1 - r * r) ** 3;
  }
  const map = new DataTexture(data, 32, 32);
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Fine ejecta don't need rigid bodies. Powder loses speed quickly in air,
// while the denser flakes follow short ballistic arcs.
export class CeramicParticles {
  readonly flakes = new InstancedMesh(
    new IcosahedronGeometry(1),
    new MeshBasicMaterial({ color: "#ffefd9" }),
    capacity,
  );
  readonly dust = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      size: 0.14,
      alphaMap: powderMap(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    }),
  );
  private positions = new BufferAttribute(new Float32Array(capacity * 3), 3);
  private colors = new BufferAttribute(new Float32Array(capacity * 4), 4);
  private pose = new Object3D();
  private particles: {
    origin: Vector3;
    velocity: Vector3;
    age: number;
    life: number;
    size: number;
  }[] = [];
  constructor() {
    this.flakes.visible = this.dust.visible = false;
    this.flakes.frustumCulled = this.dust.frustumCulled = false;
    this.dust.geometry
      .setAttribute("position", this.positions)
      .setAttribute("color", this.colors);
  }

  emit(
    origin: Vector3,
    rotation: Quaternion,
    random: () => number,
    broken: boolean,
    incoming?: Vector3,
  ) {
    const normal = forward.clone().applyQuaternion(rotation);
    let cone: Quaternion | undefined;
    if (incoming) {
      const reflected = incoming.clone().reflect(normal);
      if (reflected.dot(normal) < 0) normal.negate();
      if (reflected.lengthSq())
        cone = new Quaternion().setFromUnitVectors(forward, reflected);
    }
    const count = broken ? 40 : 20;
    const visible = cosmeticCount(count);
    if (this.particles.length + visible > capacity)
      this.particles.splice(0, this.particles.length + visible - capacity);
    for (let i = 0; i < count; i++) {
      const dust = i % 3 === 0;
      const a = random() * 2 * Math.PI;
      // Keep the same number of random samples as a non-ballistic strike.
      // The fracture pattern uses the rest of this stream.
      const radius = random(),
        depth = random();
      const life = dust ? 0.14 + random() * 0.12 : 0.18 + random() * 0.24;
      const size = dust ? 0 : 0.006 + random() * 0.014;
      if (i >= visible) continue;
      const velocity = new Vector3(Math.cos(a), Math.sin(a), 0);
      if (cone) {
        velocity.multiplyScalar(radius * (dust ? 0.08 : 0.17));
        velocity.z = 1;
        velocity.applyQuaternion(cone);
        velocity.addScaledVector(normal, -Math.min(0, velocity.dot(normal)));
        velocity.setLength((0.42 + depth) * (dust ? 2.7 : 5));
      } else {
        velocity.multiplyScalar((0.35 + radius) * (dust ? 1.25 : 3.2));
        velocity.z = 0.4 + depth * 2.6;
        velocity.applyQuaternion(rotation);
      }
      this.particles.push({
        origin,
        velocity,
        age: 0,
        life,
        size,
      });
    }
  }

  step(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) this.particles.splice(i, 1);
    }
    return this.particles.length > 0;
  }

  draw() {
    const pose = this.pose;
    let flakes = 0,
      dust = 0;
    for (const { origin, velocity, age, life, size } of this.particles) {
      const fade = 1 - age / life;
      const p = pose.position.copy(origin);
      if (!size) {
        p.addScaledVector(velocity, (1 - Math.exp(-5 * age)) / 5);
        p.y -= 0.38 * age * age;
        this.positions.setXYZ(dust, p.x, p.y, p.z);
        this.colors.setXYZW(dust++, 1, 0.9, 0.78, 0.32 * fade * fade);
      } else {
        p.addScaledVector(velocity, age);
        p.y += GRAVITY * age * age * 0.5;
        if (p.y < size) continue;
        pose.scale
          .set(1, 0.52, 0.27)
          .multiplyScalar(size * Math.min(1, 3 * fade));
        pose.rotation.set(
          velocity.x + 18 * age,
          13 * age,
          velocity.y - 22 * age,
        );
        pose.updateMatrix();
        this.flakes.setMatrixAt(flakes++, pose.matrix);
      }
    }
    this.flakes.count = flakes;
    this.flakes.visible = flakes > 0;
    if (flakes) this.flakes.instanceMatrix.needsUpdate = true;
    this.dust.visible = dust > 0;
    if (dust) {
      this.dust.geometry.setDrawRange(0, dust);
      this.positions.needsUpdate = this.colors.needsUpdate = true;
    }
  }

  dispose() {
    this.particles.length = 0;
    this.dust.geometry.dispose();
    this.dust.material.alphaMap!.dispose();
    this.dust.material.dispose();
    this.flakes.geometry.dispose();
    this.flakes.material.dispose();
    this.flakes.dispose();
  }
}
