import {
  Matrix3,
  Mesh,
  MeshStandardMaterial,
  type Vector3,
  Vector4,
  type Object3D,
} from "three";
import type { WeaponId } from "@/gameplay/equipment/weapons";

export const flashOffset = 0.075;

// Half width, top and bottom of the silhouette seen from the light, projected
// onto the muzzle plane (mm). The lower edge includes the lug and lower frame.
// Leave the front sight and the outer bevels outside the blocker.
const profiles: Record<WeaponId, [number, number, number]> = {
  kestrel: [15, 17, 41],
  falcon9: [12, 10, 48],
  dragon: [13, 14, 42],
  b36: [13, 13, 16],
  cmp150: [15, 21, 43],
};

// Map a ray from the point light into the rectangle's clip coordinates.
// The fixed light offset lets us project the blocker once per gun. No ray
// marching or per-part transforms, even as the slide and hammer move.
function projection(weapon: WeaponId) {
  const [width, top, bottom] = profiles[weapon];
  const distance = flashOffset * 1000;
  const height = top + bottom;
  return new Matrix3().set(
    distance / width,
    0,
    0,
    0,
    (2 * distance) / height,
    (bottom - top) / height,
    0,
    0,
    1,
  );
}

const occlusion = /* glsl */ `
#if NUM_POINT_LIGHTS > 0
  uniform vec4 gunFlash;
  uniform mat3 gunProjection;

  void gunPointLight(const in PointLight lamp, const in vec3 positionVS,
                     const in vec3 N, const in vec3 V, out IncidentLight light) {
    getPointLightInfo(lamp, positionVS, light);
    if (gunFlash.w > 0. && light.visible) {
      // Three can reorder the pool. Match the winning emitter in view space.
      vec3 delta = lamp.position - (viewMatrix * vec4(gunFlash.xyz, 1.)).xyz;
      if (dot(delta, delta) < 1.e-6) {
        vec3 ray = (positionVS - lamp.position) * mat3(viewMatrix);
        vec3 clip = gunProjection * ray;
        float edge = max(abs(clip.x), abs(clip.y));
        float feather = max(.001, .08 * clip.z);
        float inside = 1. - smoothstep(clip.z - feather, clip.z + feather, edge);
        float behind = smoothstep(${flashOffset}, ${flashOffset + 0.004}, clip.z);
        // Sample towards the near rim of a 34 mm plume so a grazing edge
        // can see it. Limit the point source's peak, especially at grazing
        // angles where the GGX highlight would otherwise saturate.
        light.direction = normalize(light.direction + N * (.034 / max(clip.z, ${flashOffset})));
        float facing = max(dot(N, V), 0.);
        light.color *= (1. - inside * behind) * .008 * (.04 + facing * facing);
      }
    }
  }
  #define getPointLightInfo(p,s,l) gunPointLight(p,s,geometryNormal,geometryViewDir,l)
#endif
`;

export function muzzleOcclusion(weapon: WeaponId) {
  const profile = projection(weapon);
  const clip = new Matrix3();
  const source = new Vector4(0, 0, 0, 0);
  const treated = new WeakSet<MeshStandardMaterial>();

  return {
    clear() {
      source.w = 0;
    },
    emit(muzzle: Mesh, position: Vector3) {
      source.set(position.x, position.y, position.z, 1);
      clip.setFromMatrix4(muzzle.matrixWorld).transpose().premultiply(profile);
    },
    attach(root: Object3D) {
      root.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        const material = object.material;
        if (
          !(material instanceof MeshStandardMaterial) ||
          treated.has(material)
        )
          return;
        treated.add(material);
        const key = material.customProgramCacheKey();
        const compile = material.onBeforeCompile;
        material.customProgramCacheKey = () => key + "-muzzle-occlusion";
        material.onBeforeCompile = (shader, renderer) => {
          compile.call(material, shader, renderer);
          shader.uniforms.gunFlash = { value: source };
          shader.uniforms.gunProjection = { value: clip };
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <lights_pars_begin>",
            "#include <lights_pars_begin>\n" + occlusion,
          );
        };
        material.needsUpdate = true;
      });
    },
  };
}
