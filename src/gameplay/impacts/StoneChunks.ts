import type Rapier from "@dimforge/rapier3d-compat";
import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
  type Texture,
} from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DEBRIS_COLLISION_GROUPS } from "@/constants/physics";
import { aggregateMap } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";
import { isStone } from "@/gameplay/impacts/impactSurface";
import type { impactSpray } from "./ImpactParticles";
import { prewarmImpact } from "./prewarmImpact";

type Stone = "concrete" | "stone" | "obsidian";
type Spray = NonNullable<ReturnType<typeof impactSpray>>;
const limit = 96;
const fadeSlots = 12;
const lifetime = 30;
const finishes = {
  concrete: {
    color: 0xe7dfd3,
    roughness: 0.92,
    thickness: 0.56,
    density: 2300,
  },
  stone: { color: 0xc1cccf, roughness: 0.78, thickness: 0.44, density: 2650 },
  obsidian: { color: 0x252934, roughness: 0.26, thickness: 0.2, density: 2400 },
};

// Two uneven fracture rims. Glass flakes taper to a single knife edge.
// Bake each hull once, keeping its exact points for the scaled collider.
function batch(surface: Stone, environment?: Texture) {
  const glass = surface === "obsidian";
  const { color, roughness, thickness } = finishes[surface];
  const map = glass ? null : aggregateMap();
  const material = new MeshStandardMaterial({
    color,
    roughness,
    map,
    bumpMap: map,
    bumpScale: 0.0012,
    vertexColors: true,
    envMap: glass && environment ? environment : null,
    // Keep the fragments in the opaque pass under the transparent dust.
    alphaHash: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute float chunkOpacity;\n" +
      shader.vertexShader.replace(
        "#include <color_vertex>",
        "#include <color_vertex>\nvColor.a *= chunkOpacity;",
      );
  };
  // One draw per occupied hull even without WEBGL_multi_draw.
  const group = new Group();
  group.name = "range:chunks:" + surface;
  const random = randomStream(7301);
  const shapes = Array.from({ length: 6 }, () => {
    const points: Vector3[] = [];
    const sides = glass ? 5 : 7;
    const width = (glass ? 0.44 : 0.68) + random() * 0.3;
    for (let i = 0; i < sides; i++) {
      const angle = ((i + 0.32 * random()) * 2 * Math.PI) / sides;
      if (glass && i === 0) {
        points.push(new Vector3(0.59, 0, 0));
        continue;
      }
      for (const side of [-1, 1]) {
        const radius = 0.31 + 0.22 * random();
        points.push(
          new Vector3(
            radius * Math.cos(angle),
            radius * Math.sin(angle) * width,
            side * thickness * (0.22 + 0.28 * random()),
          ),
        );
      }
    }
    const geometry = new ConvexGeometry(points);
    // ConvexGeometry already solved the hull. Weld just the positions so
    // Rapier can reuse its faces instead of rebuilding them on every hit.
    const solid = mergeVertices(
      new BufferGeometry().setAttribute(
        "position",
        geometry.attributes.position,
      ),
    );
    const hull = solid.attributes.position.array as Float32Array;
    const indices = new Uint32Array(solid.index!.array);
    if (map) {
      const uv: number[] = [];
      const { position } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const z = position.getZ(i);
        uv.push(position.getX(i) + z * 0.7, position.getY(i) - z * 0.6);
      }
      geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    }
    const shades: number[] = [];
    const normals = geometry.attributes.normal;
    for (let i = 0; i < normals.count; i += 3) {
      const edge = glass && Math.abs(normals.getZ(i)) < 0.65;
      const value = edge ? 2 + 3 * random() : 0.68 + 0.43 * random();
      for (let j = 0; j < 3; j++) shades.push(value, value, value);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(shades, 3));
    const opacity = new InstancedBufferAttribute(new Float32Array(limit), 1);
    geometry.setAttribute("chunkOpacity", opacity);
    const mesh = new InstancedMesh(geometry, material, limit);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    group.add(mesh);
    const live: Chunk[] = [];
    return { mesh, live, opacity, hull, indices };
  });
  return { group, shapes, material, map };
}

type Chunk = {
  body: Rapier.RigidBody;
  shape: ReturnType<typeof batch>["shapes"][number];
  instance: number;
  diameter: number;
  position: Vector3;
  previous: Vector3;
  rotation: Quaternion;
  before: Quaternion;
  sleeping: boolean;
  remaining: number;
  fade: number;
};

const forward = new Vector3(0, 0, 1);
const pose = new Object3D();

function updateOpacity(p: Chunk) {
  const { opacity } = p.shape;
  opacity.setX(p.instance, Math.min(1, p.remaining / p.fade));
  opacity.needsUpdate = true;
}

function draw(chunk: Chunk, alpha: number) {
  pose.position.lerpVectors(chunk.previous, chunk.position, alpha);
  pose.quaternion.slerpQuaternions(chunk.before, chunk.rotation, alpha);
  pose.scale.setScalar(chunk.diameter);
  pose.updateMatrix();
  const { mesh } = chunk.shape;
  mesh.setMatrixAt(chunk.instance, pose.matrix);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.boundingSphere = null;
}

// Only the strike is replicated. Rapier carries each piece from the ejecta
// cone all the way to rest on the actual geometry of the room.
export class StoneChunks extends Group {
  private readonly batches = new Map<Stone, ReturnType<typeof batch>>();
  private readonly pieces: Chunk[] = [];
  private readonly rapier: typeof Rapier;
  private readonly world: Rapier.World;
  private readonly environment?: Texture;

  constructor(
    rapier: typeof Rapier,
    world: Rapier.World,
    environment?: Texture,
  ) {
    super();
    this.rapier = rapier;
    this.world = world;
    this.environment = environment;
  }

  private pool(surface: Stone) {
    let pool = this.batches.get(surface);
    if (!pool) {
      pool = batch(surface, this.environment);
      this.batches.set(surface, pool);
      this.add(pool.group);
    }
    return pool;
  }

  prewarm() {
    // Stone and concrete use the same shader. Obsidian uses the room probe.
    for (const surface of ["concrete", "obsidian"] as const)
      prewarmImpact(this, this.pool(surface).shapes[0].mesh);
  }

  strike(
    point: Vector3,
    {
      surface,
      normal,
      reflected,
      seed,
      chunks,
      scale,
      kick,
      rebound,
      spread,
    }: Spray,
  ) {
    if (!isStone(surface)) return;
    const { shapes } = this.pool(surface);
    const { rapier, world } = this;
    const random = randomStream(Math.imul(seed, 0x9e3779b1));
    // Reflection preserves the incoming motion parallel to the face. Leave
    // this unnormalized so a head-on shot has no sideways bias.
    const tangent = reflected.clone().projectOnPlane(normal);
    const align = new Quaternion().setFromUnitVectors(forward, normal);
    const start = 2 * Math.PI * random();
    for (let i = 0; i < chunks; i++) {
      const shape = shapes[Math.floor(random() * shapes.length)];
      const diameter = scale * (0.035 + 0.022 * random());
      const collider = rapier.ColliderDesc.convexMesh(
        shape.hull.map((x) => x * diameter),
        shape.indices,
      );
      if (!collider) continue;
      // Space the pieces across the crater so none start inside the wall
      // or one another. Their local Z axis is the thin axis of the flake.
      const angle = start + (i * 2 * Math.PI) / chunks;
      const radial = new Vector3(
        Math.cos(angle),
        Math.sin(angle),
        0,
      ).applyQuaternion(align);
      const position = point
        .clone()
        .addScaledVector(radial, 0.064 * scale)
        .addScaledVector(
          normal,
          finishes[surface].thickness * diameter * 0.5 + 0.003,
        );
      const rotation = new Quaternion()
        .setFromAxisAngle(normal, 2 * Math.PI * random())
        .multiply(align);
      // A grazing shot carries the fragments down the wall in a narrow
      // fan. A square hit throws them back out in a broader cone.
      const speed = kick * (2.6 + 1.5 * random());
      const velocity = tangent
        .clone()
        .addScaledVector(normal, rebound)
        .addScaledVector(radial, spread * (0.26 + 0.4 * random()))
        .multiplyScalar(speed);
      const spin = new Vector3(
        random() - 0.5,
        random() - 0.5,
        random() - 0.5,
      ).multiplyScalar(50);
      if (this.pieces.length === limit) this.release(0);
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic()
          .setTranslation(position.x, position.y, position.z)
          .setRotation(rotation)
          .setLinvel(velocity.x, velocity.y, velocity.z)
          .setAngvel(spin)
          .setAngularDamping(1.8)
          .setCcdEnabled(true),
      );
      world.createCollider(
        collider
          .setCollisionGroups(DEBRIS_COLLISION_GROUPS)
          .setDensity(finishes[surface].density)
          .setFriction(0.84)
          .setRestitution(0.22)
          .setRestitutionCombineRule(rapier.CoefficientCombineRule.Min),
        body,
      );
      const piece = {
        body,
        shape,
        instance: shape.live.length,
        diameter,
        position,
        previous: position.clone(),
        rotation,
        before: rotation.clone(),
        sleeping: false,
        remaining: lifetime + 1,
        fade: 1,
      };
      this.pieces.push(piece);
      shape.mesh.count = shape.live.push(piece);
      shape.mesh.visible = true;
      updateOpacity(piece);
      draw(piece, 1);
    }
    // Reserve a short fade window for the oldest pieces under automatic fire.
    for (let i = 0; i < this.pieces.length - (limit - fadeSlots); i++) {
      const p = this.pieces[i];
      if (p.fade === 1) {
        p.fade = 0.2;
        p.remaining = Math.min(1, p.remaining) * p.fade;
      }
    }
  }

  step(dt: number) {
    let moving = false;
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.remaining -= dt;
      if (p.remaining <= 0) {
        this.release(i);
        continue;
      }
      if (p.remaining < p.fade) updateOpacity(p);
      const sleeping = p.body.isSleeping();
      if (sleeping && p.sleeping) continue;
      p.sleeping = sleeping;
      p.previous.copy(p.position);
      p.before.copy(p.rotation);
      p.position.copy(p.body.translation());
      p.rotation.copy(p.body.rotation());
      if (sleeping) draw(p, 1);
      else moving = true;
    }
    return moving;
  }

  draw(alpha: number) {
    for (const p of this.pieces) if (!p.sleeping) draw(p, alpha);
  }

  private release(index: number) {
    const [p] = this.pieces.splice(index, 1);
    this.world.removeRigidBody(p.body);
    // Keep each draw packed without reordering the age queue. A sleeping
    // fragment may not get another pose update after its slot changes.
    const { mesh, live } = p.shape;
    const last = live.pop()!;
    if (last !== p) {
      last.instance = p.instance;
      live[p.instance] = last;
      updateOpacity(last);
      draw(last, 1);
    }
    mesh.count = live.length;
    mesh.visible = mesh.count > 0;
  }

  dispose() {
    while (this.pieces.length) this.release(this.pieces.length - 1);
    for (const { shapes, material, map } of this.batches.values()) {
      map?.dispose();
      for (const { mesh } of shapes) {
        mesh.dispose();
        mesh.geometry.dispose();
      }
      material.dispose();
    }
    this.clear();
    this.batches.clear();
  }
}
