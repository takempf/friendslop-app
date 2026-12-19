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
    geometry.computeVertexNormals();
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
