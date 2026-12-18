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
   // Blend two cliff projections so the snow follows ledges even on
   // vertical rock. Use the ground plane for finer deposits in gullies.
   vec2 across=uv*1.8+cut*.16;
   float height=p.y/156.+cut*.11;
   float side=smoothstep(.33,.82,abs(normalize(p.xz).x));
   vec3 grain=mix(texture2D(map,vec2(across.x,height)).rgb,
                  texture2D(map,vec2(across.y,height)).rgb,side);
   float scree=texture2D(map,uv*4.8+.19*grain.g).g;
   float ledge=(grain.g-.5)*.66+(scree-.5)*.53+(cut-.5)*.55;
   float snow=smoothstep(-.045,.07,band.x+ledge);
   vec3 stone=base*clamp(grain.r+ledge*1.57,.26,1.5);
   return mix(stone,vec3(.81,.9,1.)*(.42+.85*grain.b),snow);
 }
`;

// The lake, slopes and tree crowns share a radial fog curve. View-space
// depth would change the colour of the distant ridges as the camera turns.
// A low layer collects in the valley, leaving the upper slopes clearer.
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
 #ifdef FOG_EXP2
   float path=max(distance(cameraPosition,terrainPoint)-24.,0.)*fogDensity;
   float valley=1.-smoothstep(-45.,140.,terrainPoint.y);
   float extinction=path*(.51+.35*path+.34*valley);
   float haze=1.-exp(-extinction);
   vec3 air=fogColor*mix(vec3(.29,.42,.61),vec3(.82,.9,1.),smoothstep(.27,1.45,path));
   float mist=(1.-smoothstep(-68.,30.,terrainPoint.y))*smoothstep(.08,.74,path);
   gl_FragColor.rgb=mix(mix(gl_FragColor.rgb,air,haze),fogColor,.27*mist);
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
