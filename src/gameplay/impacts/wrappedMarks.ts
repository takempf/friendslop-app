import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Matrix4,
  Mesh,
  Quaternion,
  Raycaster,
  Triangle,
  Vector3,
  type Color,
  type MeshStandardMaterial,
} from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { shadeWoodImpact, woodPatch } from "@/gameplay/props/woodImpact";
import { surfaceQuery } from "@/world/summit/architecture/geometry";
import { isStone, type ImpactSurface } from "@/gameplay/impacts/impactSurface";
import { rooms } from "@/world/summit/layout";
import { holePose, holeSpan } from "./bulletHoles";
import { breakSpan } from "./stoneBreaks";

const architecture = surfaceQuery(rooms, "all");

// A collider can have a square corner where the rendered slab has a bevel.
// Work on just the struck piece, in its own coordinates for moving props.
export function fitMark(
  id: string,
  point: Vector3,
  normal: Vector3,
  surface: ImpactSurface,
  fracture: number,
  prop?: Mesh,
) {
  const reach = prop ? 0.08 : 0.04;
  const ray = new Raycaster(
    point.clone().addScaledVector(normal, reach),
    normal.clone().negate(),
    0,
    2 * reach,
  );
  const hit = prop
    ? ray.intersectObject(prop, false)[0]
    : architecture(ray, surface);
  // A physics-only barrier or a miss just outside a bevel has no receiver.
  if (!hit) return null;
  const mesh = "mesh" in hit ? hit.mesh : prop!;
  const at = hit.point;
  const n = "mesh" in hit ? hit.normal : (hit.face?.normal ?? normal);
  const pose = holePose(at, n, id, surface);
  // Glazing is planar. Clip the transparent fracture to its own sheet in
  // the shader, without unfolding it onto the thin returns or rear face.
  if (surface === "glass") {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    return {
      pose,
      glass: mesh.geometry.boundingBox!,
      variant: -1,
      obsidian: false,
    };
  }
  const span = isStone(surface) ? breakSpan * fracture : holeSpan;
  const wrap = fold(mesh, at, n, pose, span);
  const variant = isStone(surface)
    ? Math.floor(Math.abs(point.x * 231 + point.y * 83 + point.z * 53)) % 4
    : -1;
  return {
    pose,
    wrap,
    variant,
    obsidian: surface === "obsidian",
    woodPatch: surface === "plywood" ? woodPatch(id) : 0,
  };
}

function fold(
  mesh: Mesh,
  at: Vector3,
  n: Vector3,
  pose: Matrix4,
  span: number,
) {
  const size = span * pose.getMaxScaleOnAxis();
  const radius = size * 0.5;
  // Cull before clipping. A whole wall can contain thousands of triangles.
  const source = mesh.geometry;
  const { position, normal } = source.attributes;
  const index = source.index;
  const nearby: number[] = [];
  const tri = new Triangle(),
    closest = new Vector3();
  const axis = new Vector3();
  const count = index?.count ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const a = index?.getX(i) ?? i,
      b = index?.getX(i + 1) ?? i + 1,
      c = index?.getX(i + 2) ?? i + 2;
    tri.setFromAttributeAndIndices(position, a, b, c);
    if (
      tri.closestPointToPoint(at, closest).distanceToSquared(at) >
      2 * radius * radius
    )
      continue;
    if (tri.getNormal(axis).dot(n) < -0.001) continue;
    nearby.push(a, b, c);
  }
  const patch = new BufferGeometry()
    .setIndex(nearby)
    .setAttribute("position", position)
    .setAttribute("normal", normal);
  // Clip in the surface frame so a randomly rotated pattern doesn't pick
  // up an unrelated corner outside the footprint of its circular mask.
  const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), n);
  const cut = new DecalGeometry(
    new Mesh(patch, mesh.material),
    at,
    new Euler().setFromQuaternion(rotation),
    new Vector3(size, size, size),
  );
  const { position: p, normal: q, uv } = cut.attributes;
  const inverse = new Matrix4().extractRotation(pose).transpose();
  let area = 0,
    bent = false;
  const offset = new Vector3();
  for (let i = 0; i < p.count; i++) {
    offset.fromBufferAttribute(p, i).sub(at).applyMatrix4(inverse);
    axis.fromBufferAttribute(q, i).transformDirection(inverse);
    // Unfold the neighbouring face around the intersection of the two
    // tangent planes. At a right angle the depth becomes a full UV offset.
    const travel = -offset.z / (1 + Math.max(0, axis.z));
    uv.setXY(
      i,
      (offset.x + travel * axis.x) / size + 0.5,
      (offset.y + travel * axis.y) / size + 0.5,
    );
    if (axis.z < 0.999) bent = true;
    if (i % 3 === 2)
      area += tri.setFromAttributeAndIndices(p, i - 2, i - 1, i).getArea();
  }
  // Flat hits stay in the two cheap instanced batches. An open edge with
  // no neighbouring face must still be clipped to the available surface.
  if (!bent && area >= size * size * 0.999) return;
  return { cut, boreScale: span / holeSpan };
}

type Wrap = {
  cut: BufferGeometry;
  boreScale: number;
};
type Entry = Wrap & {
  transform?: Matrix4;
  variant: number;
  woodPatch: number;
  tint: Color;
  obsidian: boolean;
};

function allocateVertices(g: BufferGeometry, capacity: number) {
  for (const [name, width] of Object.entries({
    position: 3,
    normal: 3,
    uv: 2,
    boreUv: 2,
    stonePatch: 2,
    woodPatch: 1,
    color: 3,
  }))
    g.setAttribute(
      name,
      new BufferAttribute(new Float32Array(capacity * width), width),
    );
}

// Keep edge fragments in two draws, sharing the clipped triangles. Cache
// fixed marks and transform prop-local vertices only as their owners move.
export class WrappedMarks {
  readonly holes: Mesh<BufferGeometry, MeshStandardMaterial>;
  readonly breaks: Mesh<BufferGeometry, MeshStandardMaterial>;
  private entries: Entry[] = [];
  private count = 0;
  private dirty = false;

  constructor(holes: MeshStandardMaterial, breaks: MeshStandardMaterial) {
    const g = new BufferGeometry();
    allocateVertices(g, 3); // One degenerate triangle for shader warmup.
    const bore = holes.clone();
    bore.vertexColors = true;
    bore.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\nvMapUv = boreUv;",
      );
      shader.vertexShader = "attribute vec2 boreUv;\n" + shader.vertexShader;
      shadeWoodImpact(shader);
    };
    this.holes = new Mesh(g, bore);
    this.breaks = new Mesh(g, breaks);
    this.holes.name = "props:wrapped-holes";
    this.breaks.name = "props:wrapped-breaks";
    this.holes.renderOrder = 2;
    this.breaks.renderOrder = 1;
    for (const mesh of [this.holes, this.breaks]) {
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
    }
  }

  add(
    { cut, boreScale }: Wrap,
    transform: Matrix4 | undefined,
    variant: number,
    tint: Color,
    obsidian: boolean,
    woodPatch: number,
  ) {
    const old = this.entries[this.count];
    if (old?.cut !== cut) {
      this.entries[this.count] = {
        cut,
        boreScale,
        transform: transform?.clone(),
        variant,
        woodPatch,
        tint,
        obsidian,
      };
      this.dirty = true;
    } else if (transform && old.transform && !transform.equals(old.transform)) {
      old.transform.copy(transform);
      this.dirty = true;
    }
    this.count++;
  }

  finish() {
    if (this.count !== this.entries.length) this.dirty = true;
    this.entries.length = this.count;
    this.count = 0;
    if (!this.dirty) return;
    this.dirty = false;
    const total = this.entries.reduce(
      (sum, e) => sum + e.cut.attributes.position.count,
      0,
    );
    this.holes.visible = total > 0;
    this.breaks.visible = total > 0 && this.entries.some((e) => e.variant >= 0);
    if (!total) {
      this.holes.geometry.setDrawRange(0, 0);
      return;
    }
    const g = this.holes.geometry;
    if (g.attributes.position.count < total) {
      g.dispose();
      allocateVertices(g, 2 ** Math.ceil(Math.log2(total)));
    }
    const { position, normal, uv, boreUv, stonePatch, color } = g.attributes;
    const p = new Vector3(),
      n = new Vector3();
    let j = 0;
    for (const {
      cut,
      transform,
      variant,
      tint,
      obsidian,
      boreScale,
      woodPatch,
    } of this.entries) {
      const src = cut.attributes;
      for (let i = 0; i < src.position.count; i++, j++) {
        p.fromBufferAttribute(src.position, i);
        n.fromBufferAttribute(src.normal, i);
        if (transform) {
          p.applyMatrix4(transform);
          n.transformDirection(transform);
        }
        position.setXYZ(j, p.x, p.y, p.z);
        normal.setXYZ(j, n.x, n.y, n.z);
        const x = src.uv.getX(i),
          y = src.uv.getY(i);
        uv.setXY(j, x, y);
        boreUv.setXY(
          j,
          0.5 + (x - 0.5) * boreScale,
          0.5 + (y - 0.5) * boreScale,
        );
        stonePatch.setXY(j, variant, obsidian ? 1 : 0);
        g.attributes.woodPatch.setX(j, woodPatch);
        color.setXYZ(j, tint.r, tint.g, tint.b);
      }
    }
    g.setDrawRange(0, total);
    for (const attr of Object.values(g.attributes)) attr.needsUpdate = true;
  }

  dispose() {
    this.holes.geometry.dispose();
    this.holes.material.dispose();
  }
}
