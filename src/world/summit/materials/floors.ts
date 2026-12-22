import { MeshStandardMaterial, Vector2, type Texture } from "three";
import {
  reflectionQuality,
  roomProjection,
  type RoomProbe,
} from "./reflections";
import { floorPaint } from "./floorPaint";

const surface = /* glsl */ `
  #ifndef MAPLE_COURT
    // A second, rotated footprint adds a slow change in the cement without
    // enlarging the individual grains. Alpha stores mineral coverage.
    vec2 pourUv=mat2(.189,.107,-.107,.189)*vMapUv;
    float pour=textureLod(map,pourUv,3.8).g-.04;
    diffuseColor.rgb*=1.+pour*5.;
    diffuseColor.a=opacity;
    float grout=groutCoverage(vFloorPoint.xz)*step(-.001,vFloorPoint.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,groutColor,grout);
  #endif
  vec4 ink=floorInk(vFloorPoint.xz);
  diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a*step(-.001,vFloorPoint.y));
`;

const polish = /* glsl */ `
  #ifdef MAPLE_COURT
    roughnessFactor += clamp((.49-sampledDiffuseColor.g)*.65,-.06,.2);
  #else
    float exposed = (1.-grout)*(1.-ink.a);
    float fleck = max(0., sampledDiffuseColor.a-.035)*exposed;
    roughnessFactor += clamp((.04-sampledDiffuseColor.g-pour)*1.6,-.05,.06);
    roughnessFactor = mix(roughnessFactor,.68,grout);
    roughnessFactor -= .085*fleck;
  #endif
`;

// Reflect the eye ray into a box matching the actual room footprint. A coarse
// mip represents the broad highlights of a honed or lacquered floor.
const reflection = /* glsl */ `
  if (reflectionQuality>=2. && vFloorPoint.y > -0.001) {
    vec3 reflected = normalize(vFloorPoint-cameraPosition);
    reflected.y = -reflected.y;
    #ifndef MAPLE_COURT
      // Break up the reflection just a little across the polished surface.
      vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      reflected = mix(reflected,ray,.35);
    #endif
    reflected.y = max(0.0001,reflected.y);
    vec3 hit = roomHit(vFloorPoint,reflected,0.04);
    float level=clamp(roughnessFactor*6.5+0.035*hit.z,1.45,3.25)+1.;
    if(reflectionQuality<3.) level=4.;
    vec4 surface=roomSample(hit.xy,level);
    vec3 roomLight=surface.rgb;
    float grazing=pow(1.-clamp(reflected.y,0.,1.),3.);
    float strength=(0.13+0.41*grazing)*(1.-roughnessFactor);
    #ifndef MAPLE_COURT
      // Soften the transition where a blurred reflection crosses from the
      // ceiling onto a wall. The two faces occupy separate atlas tiles.
      vec2 edge=abs(fract(hit.xy*vec2(3.,2.))-.5);
      float corner=smoothstep(.32,.46,max(edge.x,edge.y));
      roomLight*=mix(.53,1.,surface.a);
      roomLight=mix(roomLight,vec3(.12,.13,.14)*roomTint,corner);
      strength*=.68*(1.-.85*grout);
    #else
      // Preserve the contrast of dark markings at shallow viewing angles.
      strength*=mix(1.,0.23,ink.a);
    #endif
    #if NUM_HEMI_LIGHTS > 0
      strength*=clamp(hemisphereLights[0].skyColor.g*0.62,0.28,1.);
    #endif
    outgoingLight=mix(outgoingLight,roomLight*1.47,strength);
  }
  #ifndef MAPLE_COURT
    // Mineral faces catch the incident light and fade into the filtered
    // aggregate at distance. Never add an emissive sparkle in a dark room.
    outgoingLight += min(totalSpecular * 2.4, vec3(.085)) * fleck;
  #endif
`;

export function floorFinish(
  { zone, uniforms, floor }: RoomProbe,
  occlusion: Texture,
  normalMap: Texture | null = null,
) {
  const material = new MeshStandardMaterial({
    map: floor,
    normalMap,
    normalScale: new Vector2(0.13, 0.13),
    roughness: zone === "court" ? 0.27 : 0.235,
    aoMap: occlusion,
  });
  const paint = floorPaint[zone];
  if (zone === "court")
    material.defines = { ...material.defines, MAPLE_COURT: 1 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { reflectionQuality });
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
        ${paint}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\n" + polish,
      )
      .replace(
        "#include <opaque_fragment>",
        reflection + "\n#include <opaque_fragment>",
      )
      .replace(
        "#include <map_fragment>",
        "#include <map_fragment>\n" + surface,
      );
  };
  material.customProgramCacheKey = () => "floor-" + zone;
  material.addEventListener("dispose", () => {
    occlusion.dispose();
  });
  return material;
}
