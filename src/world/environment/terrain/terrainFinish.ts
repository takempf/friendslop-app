import { gameConfig } from "@/config";
import type { Weather } from "../weather/Weather";
import { lakeWidth, windowX, basinZ } from "./grid";
import type { MeshLambertMaterial, Texture } from "three";

// The far slopes occupy only a small part of the screen. Break up the
// snow line and exposed rock per pixel instead of subdividing the mesh.
const surface = /* glsl */ `
 vec3 ground(vec3 p,vec2 band, vec3 base){
   if(band.y<.5){
     vec2 uv=(p.xz+p.y*vec2(.36,.23))/9.;
     vec3 fine=texture2D(map,uv).rgb;
     float variation=texture2D(map,uv*.23).g;
     vec3 grains=texture2D(map,uv*5.3).rgb;
     float grit=(grains.b-.5)*.79+(grains.g-.5)*.51;
     float seam=smoothstep(.0,.075,abs(fine.g-.46+.12*grit));
     float grain=clamp(.89+.42*grit+.18*seam,.53,1.48);
     return base*grain*fine.r*(.65+.7*variation)*mix(vec3(.75,.85,.84),vec3(1.18,1.07,.93),fine.g);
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
  weather: Weather,
) {
  shader.uniforms.basinAir = { value: weather.air };
  shader.uniforms.surfaceWeather = { value: weather.surface };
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
    "uniform vec4 basinAir, surfaceWeather;\n" +
    point +
    shader.fragmentShader.replace(
      "#include <fog_fragment>",
      `
 #ifdef FOG_EXP2
   float path=max(distance(cameraPosition,terrainPoint)-24.,0.)*fogDensity;
   float valley=1.-smoothstep(-45.,140.,terrainPoint.y);
   float extinction=path*(.29+.27*path+.26*valley);
   float haze=1.-exp(-extinction);
   vec3 air=fogColor*mix(vec3(.29,.42,.61),vec3(.82,.9,1.),smoothstep(.27,1.45,path));
   float mist=(1.-smoothstep(-68.,30.,terrainPoint.y))*smoothstep(.08,.74,path);
   vec3 dry=mix(mix(gl_FragColor.rgb,air,haze),fogColor,.16*mist);
   // The low bank rises from the lake. Vary it continuously across shore,
   // crowns and water, keeping the first few metres in front of the glass clear.
   float drift=basinAir.w*.018180513;
   float bank=sin(dot(terrainPoint.xz,vec2(.026,.019))-drift);
   float top=basinAir.z+bank*9.;
   float layer=1.-smoothstep(top-30.,top+62.,terrainPoint.y);
   float curtain=.93+.14*sin(dot(terrainPoint.xz,vec2(.014,.008))-drift);
   float damp=path*(basinAir.x*3.25*curtain+basinAir.y*layer*8.);
   gl_FragColor.rgb=mix(dry,fogColor,1.-exp(-damp));
 #endif`,
    );
}
export function terrainFinish(
  weather: Weather,
): MeshLambertMaterial["onBeforeCompile"] {
  return (shader) => {
    landscapeHaze(shader, weather);
    shader.vertexShader =
      "varying float slopeY;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n slopeY=normal.y;",
      );
    shader.uniforms.snowDetail = {
      get value() {
        return gameConfig.effects === "medium" || gameConfig.effects === "high";
      },
    };
    shader.fragmentShader =
      "varying float slopeY; uniform bool snowDetail;\n" +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_pars_fragment>",
        "#include <map_pars_fragment>\n" + surface,
      )
      .replace("#include <map_fragment>", "")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
 vec3 rock=ground(terrainPoint,vMapUv,diffuseColor.rgb);
 float ledge=smoothstep(.36,.92,slopeY);
 rock*=1.-.31*ledge*surfaceWeather.x;
 float patchiness=snowDetail && surfaceWeather.y>.0 ? texture2D(map,terrainPoint.xz/19.).g : .5;
 float settled=surfaceWeather.y*ledge;
 float powder=smoothstep(.02,.64,settled*(.63+.74*patchiness));
 diffuseColor.rgb=mix(rock,vec3(.78,.86,.94)*(.73+.4*patchiness),powder);`,
      );
  };
}

// Sample depth in world space so the turquoise shelf follows both islands
// and the far shore. Break up the sky tint with two moving ripple scales.
export function lakeFinish(
  depth: Texture,
  detail: Texture,
  weather: Weather,
): MeshLambertMaterial["onBeforeCompile"] {
  return (shader) => {
    landscapeHaze(shader, weather);
    shader.uniforms.lakeDepth = { value: depth };
    shader.uniforms.lakeRipples = { value: detail };
    shader.fragmentShader =
      `
      uniform sampler2D lakeDepth, lakeRipples;
    ` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec2 lakeUV=(terrainPoint.xz-vec2(${windowX.toFixed(2)},${basinZ.toFixed(2)}))/${lakeWidth.toFixed(1)}+.5;
      vec2 wind=vec2(4.,6.)*basinAir.w/256.;
      vec2 p=terrainPoint.xz;
      float small=texture2D(lakeRipples,p*vec2(.041,.095)+wind).g-.5;
      float swell=texture2D(lakeRipples,p*vec2(.005,.025)-wind*.25).g-.5;
      vec3 view=normalize(cameraPosition-terrainPoint);
      float waves=(small*.5+swell*.29)*(.7+.97*surfaceWeather.z);
      vec2 basin=texture2D(lakeDepth,lakeUV+waves*vec2(.008,.035)).rg;
      float reflected=pow(clamp(1.-view.y+waves*.27,0.,1.),4.);
      vec3 deep=mix(vec3(.017,.18,.197),vec3(.006,.045,.105),smoothstep(.01,.74,basin.r));
      vec3 sky=mix(vec3(.19,.35,.48),vec3(.011,.051,.077),basin.g);
      sky=mix(sky,vec3(.19,.24,.29)*(1.-.65*basin.g),basinAir.x);
      diffuseColor.rgb=mix(deep,sky,reflected*.84)*(1.+waves)*(1.-.27*basin.g);
    `,
      );
  };
}
