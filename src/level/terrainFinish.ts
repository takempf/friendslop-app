import type { MeshLambertMaterial } from "three";

// The far slopes occupy only a small part of the screen. Break up the
// snow line and exposed rock per pixel instead of subdividing the mesh.
const surface = /* glsl */ `
 vec3 ground(vec3 p,vec2 band, vec3 base){
   if(band.y<.5){
     vec2 uv=(p.xz+p.y*vec2(.36,.23))/9.;
     vec3 fine=texture2D(map,uv).rgb;
     float variation=texture2D(map,uv*.23).g;
     return base*fine.r*(.72+.54*variation)*mix(vec3(.77,.89,.85),vec3(1.14,1.05,.97),fine.g);
   }
   vec2 uv=p.xz/374.;
   float cut=texture2D(map,uv).g;
   vec2 face=vec2(uv.x+uv.y, p.y/185.);
   face+=vec2(.047,.09)*cut;
   vec3 grain=texture2D(map,face).rgb;
   float scree=texture2D(map,face*vec2(2.8,1.6)+.14*grain.g).g;
   float ledge=(grain.g-.5)*.62+(scree-.5)*.35+(cut-.5)*.56;
   float snow=smoothstep(-.045,.07,band.x+ledge);
   vec3 stone=base*clamp(grain.r+ledge*1.57,.26,1.5);
   return mix(stone,vec3(.81,.9,1.)*(.47+.74*grain.b),snow);
 }
`;

// The lake, slopes and tree crowns share a radial fog curve. View-space
// depth would change the colour of the distant ridges as the camera turns.
export function landscapeHaze(
  shader: Parameters<MeshLambertMaterial["onBeforeCompile"]>[0],
) {
  const point = "varying vec3 terrainPoint;\n";
  shader.vertexShader =
    point +
    shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
    vec4 landscapePoint = vec4(transformed,1.);
    #ifdef USE_INSTANCING
      landscapePoint = instanceMatrix * landscapePoint;
    #endif
    terrainPoint=(modelMatrix*landscapePoint).xyz;
  `,
    );
  shader.fragmentShader =
    point +
    shader.fragmentShader.replace(
      "#include <fog_fragment>",
      `
 #ifdef USE_FOG
   float range=distance(cameraPosition,terrainPoint);
   float haze=smoothstep(fogNear,fogFar,range);
   float valley=1.-smoothstep(-65.,185.,terrainPoint.y);
   vec3 air=fogColor*mix(vec3(.45,.63,.84),vec3(.91,.96,1.),haze);
   gl_FragColor.rgb=mix(gl_FragColor.rgb,air,haze*(.63+.33*valley));
 #endif`,
    );
}
export const terrainFinish: MeshLambertMaterial["onBeforeCompile"] = (
  shader,
) => {
  landscapeHaze(shader);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <map_pars_fragment>",
      "#include <map_pars_fragment>\n" + surface,
    )
    .replace("#include <map_fragment>", "")
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
 diffuseColor.rgb=ground(terrainPoint,vMapUv,diffuseColor.rgb);`,
    );
};
