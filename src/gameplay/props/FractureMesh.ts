import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Sphere,
  type Texture,
} from "three";
import { plywoodBuffer, writePlywood } from "./plywood";
import { maxPieces, type fractureSheet } from "./woodFracture";

function buffer(vertices: number) {
  const g = plywoodBuffer(vertices);
  g.setAttribute("piece", new BufferAttribute(new Uint8Array(vertices), 1));
  for (const attribute of Object.values(g.attributes))
    (attribute as BufferAttribute).setUsage(DynamicDrawUsage);
  g.boundingSphere = new Sphere();
  g.setDrawRange(0, 0);
  return g;
}

// Each triangle has three private vertices. Three's computeVertexNormals
// clears and normalizes the full pooled capacity, including the unused tail.
function updateNormals(geometry: BufferGeometry, count: number) {
  const p = geometry.attributes.position.array;
  const normal = geometry.attributes.normal.array;
  for (let i = 0; i < count * 3; i += 9) {
    const ax = p[i + 3] - p[i],
      ay = p[i + 4] - p[i + 1],
      az = p[i + 5] - p[i + 2];
    const bx = p[i + 6] - p[i],
      by = p[i + 7] - p[i + 1],
      bz = p[i + 8] - p[i + 2];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normal[i] = normal[i + 3] = normal[i + 6] = x * scale;
    normal[i + 1] = normal[i + 4] = normal[i + 7] = y * scale;
    normal[i + 2] = normal[i + 5] = normal[i + 8] = z * scale;
  }
}

// Every vertex belongs to exactly one rigid piece. A small matrix palette
// draws the entire split in one call even on devices without multi-draw.
export class FractureMesh extends Mesh<BufferGeometry, MeshStandardMaterial> {
  readonly poses = Array.from({ length: maxPieces }, () => new Matrix4());

  constructor(veneer: Texture, capacity = 12288) {
    super(
      buffer(capacity),
      new MeshStandardMaterial({
        vertexColors: true,
        map: veneer,
        roughness: 0.84,
      }),
    );
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.woodPose = { value: this.poses };
      shader.vertexShader =
        `attribute float piece;
        uniform mat4 woodPose[${maxPieces}];
        ` +
        shader.vertexShader
          .replace(
            "#include <beginnormal_vertex>",
            `
            #include <beginnormal_vertex>
            mat4 pose = woodPose[int(piece)];
            objectNormal = mat3(pose) * objectNormal;
          `,
          )
          .replace(
            "#include <begin_vertex>",
            `
            #include <begin_vertex>
            transformed = (pose * vec4(transformed, 1.)).xyz;
          `,
          );
    };
    // Positions are piece-local on the CPU. The gameplay rays use Rapier.
    this.raycast = () => {};
  }

  fill({ pieces, fray }: ReturnType<typeof fractureSheet>) {
    const count = pieces.reduce((sum, p) => sum + p.plan.count, 0);
    if (count > this.geometry.attributes.position.count) {
      this.geometry.dispose();
      this.geometry = buffer(Math.ceil(count / 3072) * 3072);
    }
    const geometry = this.geometry;
    let start = 0;
    for (const [index, { plan }] of pieces.entries()) {
      writePlywood(geometry, start, plan, fray);
      geometry.attributes.piece.array.fill(index, start, start + plan.count);
      start += plan.count;
    }
    updateNormals(geometry, count);
    geometry.setDrawRange(0, count);
    for (const attribute of Object.values(geometry.attributes)) {
      const attr = attribute as BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
