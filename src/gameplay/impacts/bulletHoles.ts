import {
  DataTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";
import { shadeWoodImpact, woodImpactMap } from "@/gameplay/props/woodImpact";
import { grainField } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";
import {
  impactSeed,
  type ImpactSurface,
} from "@/gameplay/impacts/impactSurface";

export const holeSpan = 0.084;

// The bore is independent of any material knocked away around it. Use a
// mipmapped cutout so the bright torn edge survives at range.
function puncture() {
  const size = 128;
  const rand = randomStream(7325);
  const grain = grainField(
    size,
    [
      [6, 0.3],
      [13, 0.22],
      [34, 0.14],
      [75, 0.1],
    ],
    rand,
  );
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < grain.length; i++) {
    const x = ((i % size) + 0.5) / size - 0.5;
    const y = (Math.floor(i / size) + 0.5) / size - 0.5;
    const r = Math.hypot(x, y) + 0.44 * grain[i] + 0.03 * (rand() - 0.5);
    const edge = Math.min(1, Math.max(0, (r - 0.222) * 17));
    const shade =
      17 + r * (55 + rand() * 56) + edge * (67 + rand() * 91) - y * 56;
    data.set([shade, shade * 0.94, shade * 0.87, r < 0.33 ? 255 : 0], i * 4);
  }
  const map = new DataTexture(data, size, size);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function holeBatch(capacity: number, targetRadius?: number) {
  const geometry = new PlaneGeometry(holeSpan, holeSpan);
  geometry.setAttribute(
    "recess",
    new InstancedBufferAttribute(new Float32Array(capacity), 1),
  );
  const material = new MeshStandardMaterial({
    map: puncture(),
    normalMap: targetRadius ? null : woodImpactMap(),
    alphaTest: 0.42,
    roughness: 0.98,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    depthWrite: false,
  });
  // The ceramic targets are thin discs. Cut off the part of a hit beyond
  // the rim in the same coordinate frame as the moving target.
  if (targetRadius) {
    geometry.setAttribute(
      "targetCenter",
      new InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
    );
    material.defines = { ...material.defines, TARGET_RADIUS: targetRadius };
  } else {
    geometry.setAttribute(
      "woodPatch",
      new InstancedBufferAttribute(new Float32Array(capacity), 1),
    );
  }
  // A bore in the floor of a break shifts with that floor as the eye moves.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `attribute float recess;
       #ifdef TARGET_RADIUS
         attribute vec3 targetCenter;
         varying vec3 vTargetOffset;
       #endif
      ` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
       #ifdef TARGET_RADIUS
         vTargetOffset = (instanceMatrix*vec4(position,1.)).xyz-targetCenter;
       #else
       if (recess > 0.) {
         mat4 pose = modelViewMatrix * instanceMatrix;
         vec3 eye = -pose[3].xyz * mat3(pose);
         vec2 slope = eye.xy / max(.001,eye.z);
         transformed.xy = position.xy*(1.-smoothstep(1.65,3.1,length(slope))) + slope*recess;
       }
       #endif`,
      );
    if (targetRadius)
      shader.fragmentShader =
        "varying vec3 vTargetOffset;\n" +
        shader.fragmentShader.replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
         if (dot(vTargetOffset,vTargetOffset)>TARGET_RADIUS*TARGET_RADIUS) discard;`,
        );
    else shadeWoodImpact(shader);
  };
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

const forward = new Vector3(0, 0, 1);
export function holePose(
  point: Vector3,
  normal: Vector3,
  id = "",
  surface?: ImpactSurface,
) {
  const angle = point.x * 71 + point.y * 131 + point.z * 43 + impactSeed(id);
  // Uniform scale keeps the bore, the stone relief and its recess aligned.
  const variation =
    0.82 +
    0.36 * randomStream(Math.imul(Math.round(angle * 1000), 0x9e3779b1))();
  const size = surface === "obsidian" ? variation * 0.66 : variation;
  // The range veneer runs vertically, the maple court along world X.
  const roll =
    surface === "plywood"
      ? (Math.abs(normal.y) > 0.9 ? Math.PI / 2 : 0) +
        (Math.round(angle) % 2) * Math.PI
      : angle;
  const q = new Quaternion()
    .setFromUnitVectors(forward, normal)
    .multiply(new Quaternion().setFromAxisAngle(forward, roll));
  return new Matrix4()
    .makeRotationFromQuaternion(q)
    .scale(new Vector3(size, size, size))
    .setPosition(point.clone().addScaledVector(normal, 0.0006));
}
