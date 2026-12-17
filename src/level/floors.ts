import { MeshStandardMaterial, type Texture } from "three";
import { roomProjection, type RoomProbe } from "./reflections";
import { floorPaint } from "./floorPaint";

// Reflect the eye ray into a box matching the actual room footprint. A coarse
// mip represents the broad highlights of a honed or lacquered floor.
const reflection = /* glsl */ `
  if (vFloorPoint.y > -0.001) {
    vec3 reflected = normalize(vFloorPoint-cameraPosition);
    reflected.y = max(0.0001,-reflected.y);
    vec3 hit = roomHit(vFloorPoint,reflected,0.04);
    float level=clamp(roughnessFactor*6.5+0.035*hit.z,1.45,3.25)+1.;
    vec3 roomLight=textureLod(roomAtlas,hit.xy,level).rgb;
    float grazing=pow(1.-clamp(reflected.y,0.,1.),3.);
    float strength=(0.13+0.41*grazing)*(1.-roughnessFactor);
    #ifdef MAPLE_COURT
      // Preserve the contrast of dark markings at shallow viewing angles.
      strength*=mix(1.,0.23,ink.a);
    #endif
    #if NUM_HEMI_LIGHTS > 0
      strength*=clamp(hemisphereLights[0].skyColor.g*0.62,0.28,1.);
    #endif
    outgoingLight=mix(outgoingLight,roomLight*1.47,strength);
  }
`;

export function floorFinish(
  { zone, uniforms, floor }: RoomProbe,
  roughness: number,
  occlusion: Texture,
) {
  const material = new MeshStandardMaterial({
    map: floor,
    roughness,
    aoMap: occlusion,
  });
  const paint = floorPaint[zone];
  if (zone === "court")
    material.defines = { ...material.defines, MAPLE_COURT: 1 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // Reuse the albedo sample for duller seams and small differences in polish.
    shader.uniforms.baseGreen = {
      value: { atrium: 0.79, court: 0.49, range: 0.515 }[zone],
    };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vFloorPoint;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFloorPoint = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vFloorPoint;
        ${roomProjection}
        uniform float baseGreen;
        ${paint}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor += clamp((baseGreen-sampledDiffuseColor.g)*0.65,-0.06,0.2);",
      )
      .replace(
        "#include <opaque_fragment>",
        reflection + "\n#include <opaque_fragment>",
      );
    if (paint)
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
      vec4 ink=floorInk(vFloorPoint.xz);
      diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a*step(-.001,vFloorPoint.y));`,
      );
  };
  material.customProgramCacheKey = () => "floor-" + zone;
  material.addEventListener("dispose", () => {
    occlusion.dispose();
  });
  return material;
}
