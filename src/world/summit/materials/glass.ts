import { ShaderMaterial, UniformsLib, UniformsUtils } from "three";
import { floorPaint } from "./floorPaint";
import { GLASS_DEPTH } from "@/world/summit/layout";
import {
  reflectionQuality,
  roomProjection,
  type RoomProbe,
} from "./reflections";

export function glazing({ zone, uniforms, floor }: RoomProbe) {
  const paint = floorPaint[zone];
  return new ShaderMaterial({
    name: "Architectural glass",
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      ...uniforms,
      reflectionQuality,
      floorMap: { value: floor },
      floorRepeat: { value: floor.repeat },
    },
    vertexShader: /* glsl */ `
      varying vec3 worldPosition;
      varying vec3 paneNormal;
      varying float pane;
      varying float depthInPanes;
      void main() {
        worldPosition = (modelMatrix * vec4(position,1.)).xyz;
        pane = uv.x;
        depthInPanes = uv.y;
        paneNormal = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPosition,1.);
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform vec3 fogColor;
      uniform sampler2D floorMap;
      uniform vec2 floorRepeat;
      varying vec3 worldPosition;
      varying vec3 paneNormal;
      varying float pane;
      varying float depthInPanes;

      ${roomProjection}
      ${paint || "vec4 floorInk(vec2 p) { return vec4(0.); }"}

      // A slight bow between bonded edges, with much finer roller waves.
      // Keep the slope in pane space so it stays fixed when the camera moves.
      vec3 glassNormal() {
        vec3 across = vec3(paneNormal.z,0.,-paneNormal.x);
        float u = dot(across,worldPosition);
        float y = worldPosition.y;
        float bow = (fract(pane)-0.5)*0.006;
        float dx = bow + 0.0012*sin(u*2.3+y*0.7) + 0.00045*sin(u*10.-y);
        float dy = 0.0014*sin(y*1.7-u*0.5) + 0.00055*sin(y*8.+u*1.2);
        return normalize(paneNormal+across*dx+vec3(0.,dy,0.));
      }

      vec3 reflection(vec3 ray) {
        if(reflectionQuality<1.) return vec3(.035,.05,.065);
        vec3 hit = roomHit(worldPosition,ray,0.012);
        if(reflectionQuality<3.) {
          if(hit.x>2./3. && hit.y>.5) return ${zone === "court" ? "vec3(.12,.13,.14)" : "vec3(.036,.040,.045)"};
          vec4 tile=roomSample(hit.xy,reflectionQuality<2.?3.:1.5);
          return mix(fogColor,tile.rgb,tile.a);
        }
        // Limit the mip footprint at face boundaries and pane joints.
        vec2 footprint = fwidth(hit.xy)*vec2(textureSize(roomAtlas,0));
        float mip = clamp(log2(max(1.,max(footprint.x,footprint.y))),0.,1.5);
        // The sixth tile uses the same floor finish and analytic markings as the scene.
        if (hit.x > 2./3. && hit.y > 0.5) {
          vec2 p = worldPosition.xz+hit.z*ray.xz;
          vec3 floorColor = textureLod(floorMap,p*vec2(0.5,-0.5)*floorRepeat,3.+mip).rgb;
          ${zone === "court" ? "" : "floorColor = mix(floorColor,groutColor,groutCoverage(p));"}
          vec4 ink = floorInk(p);
          return mix(floorColor,ink.rgb,ink.a)*0.75;
        }
        // Opposite glazing reflects the changing horizon through the room.
        float level = max(mip,clamp(0.035*hit.z,0.2,1.5));
        vec4 surface = roomSample(hit.xy,level);
        vec3 sky = fogColor * mix(1.,0.42,smoothstep(0.,0.6,abs(ray.y)));
        float wallHeight = (worldPosition.y+ray.y*hit.z)/(2.*roomExtent.y);
        float wash = mix(0.58,1.,smoothstep(0.,0.85,wallHeight));
        return mix(sky,surface.rgb*wash,smoothstep(0.25,1.,surface.a));
      }

      void main(){
        vec3 view = normalize(worldPosition-cameraPosition);
        vec3 normal = reflectionQuality>=3.?glassNormal():paneNormal;
        vec3 reflected = reflection(reflect(view,normal));
        float grazing = 1.-clamp(dot(-view,normal),0.,1.);
        float fresnel = 0.095+0.46*pow(grazing,4.);
        float highlight = smoothstep(0.68,0.98,min(reflected.r,reflected.g));
        float coverage = fresnel + 0.14*highlight;
        vec3 tint = reflected*vec3(0.92,0.98,1.) + vec3(0.008,0.018,0.027);

        // Trace the refracted view across the slab. A bond reads as a hairline
        // head-on and reveals its green cut edge and rear lip at a grazing angle.
        vec3 through = refract(view,paneNormal,1./1.52);
        vec3 across = vec3(paneNormal.z,0.,-paneNormal.x);
        vec3 slope = through / max(.1,-dot(through,paneNormal));
        float shift = depthInPanes * dot(slope,across);
        float width = max(fwidth(pane),0.0001);
        float front = fract(pane+.5)-.5;
        float rear = front + shift;
        float span = .5 * abs(shift) + .001;
        float edge = clamp((span-abs(front+.5*shift))/width+.5,0.,min(1.,2.*span/width));
        float lip = clamp((.0009-abs(front))/width+.5,0.,min(1.,.0018/width));
        float bond = clamp((.001-abs(rear))/width+.5,0.,min(1.,.002/width));
        float rearY = worldPosition.y + slope.y * ${GLASS_DEPTH};
        float endGap = roomExtent.y - abs(rearY - roomCenter.y);
        float aa = max(.0001,.5*fwidth(rearY));
        edge = max(edge,1.-smoothstep(-aa,aa,endGap));
        bond = max(bond,1.-smoothstep(.001,.002+aa,abs(endGap)));
        if (depthInPanes == 0.) { edge = 1.; lip = bond = 0.; }
        tint = mix(tint,vec3(.034,.16,.15),.78*edge);
        tint = mix(tint,vec3(.008,.04,.05),.9*bond);
        tint = mix(tint,vec3(.54,.79,.82),.76*lip);
        gl_FragColor = vec4(tint,min(.92,coverage+.33*edge+.14*bond+.18*lip));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
