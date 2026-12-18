import { cementVariation } from "./concrete";
import { MeshStandardMaterial, Vector2, type Texture } from "three";
import { roomProjection, type RoomProbe } from "./reflections";
import { floorPaint } from "./floorPaint";

// A directional light otherwise reflects straight through a solid roof
// with shadows off or beyond the shadow camera. Only glass has low alpha
// in the room atlas. This leaves the ceiling emitters and score flashes alone.
const windowLight = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    void floorDaylight(const in DirectionalLight lamp, out IncidentLight incident) {
      getDirectionalLightInfo(lamp, incident);
      vec3 ray = inverseTransformDirection(incident.direction, viewMatrix);
      vec2 uv = roomHit(vFloorPoint, ray, .012).xy;
      float wall = textureLod(roomAtlas, uv, 1.).a;
      incident.color *= 1. - smoothstep(.25, 1., wall);
    }
    #define getDirectionalLightInfo floorDaylight
  #endif
`;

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
    #ifndef MAPLE_COURT
      // The seal catches the overhead lights in a broad, broken reflection.
      strength*=1.12;
      roomLight*=1.+.38*smoothstep(.5,.95,roomLight.g);
    #endif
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
  normalMap: Texture | null = null,
) {
  const material = new MeshStandardMaterial({
    map: floor,
    normalMap,
    normalScale: new Vector2(0.22, 0.22),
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
      value: zone === "court" ? 0.49 : 0.37,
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
        "#include <lights_pars_begin>",
        "#include <lights_pars_begin>\n" + windowLight,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor += clamp((baseGreen-sampledDiffuseColor.g)*0.65,-0.06,0.2);",
      )
      .replace(
        "#include <opaque_fragment>",
        reflection + "\n#include <opaque_fragment>",
      );
    const slab =
      zone === "court"
        ? ""
        : `
      ${cementVariation}
      diffuseColor.rgb=mix(vec3(.38,.37,.35),diffuseColor.rgb,.58);
      // Saw cuts in the polished slab, aligned with the structural bays.
      vec2 plan=vFloorPoint.xz-roomCenter.xz;
      float cut=max(dashes(plan.x,.011,${zone === "range" ? "3.5" : "3."}),
                    dashes(plan.y,.011,3.));
      diffuseColor.rgb*=${zone === "atrium" ? "1.08" : zone === "range" ? ".65" : ".75"}*(1.-.49*cut);`;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      ${slab}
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
