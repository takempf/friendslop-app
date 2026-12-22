import {
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from "three";
import type { GraphicsSettings } from "@/engine/rendering/settings";
import { randomStream } from "@/world/summit/architecture/geometry";
import {
  windows,
  type FacilityView,
} from "@/world/summit/architecture/visibility";
import type { Daylight } from "../sky/Daylight";
import { windowRays } from "../windowRays";
import { createRainSheets } from "./rainSheets";

const count = { off: 0, low: 4800, medium: 10400, high: 16800 };
const flakeThreshold = 0.51;

// Local rain and snow share the same batch. Only the quad faces the
// eye, so strafing and zooming preserve the parallax of individual drops.
const vertex = /* glsl */ `
  varying vec3 weatherRay;
  attribute vec4 seed;
  uniform vec4 motion, rainTravel, rainSpeeds;
  uniform float windSpeed;
  uniform vec3 origin, span, nearOrigin, nearSpan, sourceDirection, rainLight;
  varying vec3 reflection;
  varying vec2 highlight;
  varying vec2 local;
  varying float alpha, flake;
  void main(){
    flake=step(${flakeThreshold},seed.w);
    float amount=mix(motion.z,motion.w,flake);
    float t=motion.x;
    float r=fract(seed.w*27.);
    int drop=int(4.*r);
    float fall=mix(rainSpeeds[drop],1.+floor(1.65*r),flake);
    float descent=mix(rainTravel[drop],fall*t,flake);
    float sway=t*.09817477*(7.+floor(seed.y*9.))+seed.z*70.;
    vec3 drift=vec3(.5*motion.y,-descent,.125*motion.y);
    drift.xz+=flake*vec2(sin(sway)*.43,cos(2.*sway)*.19);
    // Concentrate two thirds of the drops near the windows. Leave the
    // other drops and all snow in the full volume for depth.
    bool closeDrop=seed.w<${(2 * flakeThreshold) / 3};
    vec3 volume=closeDrop ? nearSpan : span;
    vec3 cell=fract(seed.xyz+drift/volume);
    vec3 pos=(closeDrop ? nearOrigin : origin)+cell*volume;
    // Fade the entire streak before it can cross the outside face of the
    // glazing. The opaque depth buffer masks partitions, frames and slopes.
    vec3 edge=min(cell,1.-cell)*volume;
    float border=smoothstep(mix(.18,.38,flake),mix(.7,2.3,flake),min(edge.x,min(edge.z,edge.y)));
    vec4 eye=viewMatrix*vec4(pos,1.);
    float depth=-eye.z;
    vec3 velocity=vec3(windSpeed,-fall,.25*windSpeed);
    vec3 flow=mat3(viewMatrix)*velocity;
    vec2 axis=flow.xy+flow.z*eye.xy/max(depth,.1);
    axis=mix(axis,vec2(0.,1.),flake);
    vec2 dir=axis/max(.001,length(axis));
    float size=(.65+.82*r);
    float width=mix(max(.01*size,.00085*depth),.040*size,flake);
    // Half the projected distance travelled during a 1/48 s exposure.
    float extent=mix(min(.18,length(axis)/96.),width,flake);
    vec2 across=vec2(dir.y,-dir.x);
    eye.xy+=dir*position.y*extent+across*position.x*width;
    // Clip the expanded quad, including the tips of slanted streaks.
    weatherRay=eye.xyz*mat3(viewMatrix);
    if(flake<.5){
      // A moving drop reflects the light along one side of its trail. Light
      // coming from behind the drop also shines through it toward the eye.
      vec3 ray=normalize(pos-cameraPosition);
      vec3 side=vec3(across,0.)*mat3(viewMatrix);
      float facing=max(0.,dot(ray,sourceDirection));
      float forward=facing*facing;
      float glint=fract(seed.w*71.3);
      reflection=rainLight*(.27+.54*forward+1.35*forward*forward*forward)*(.6+glint);
      highlight=vec2(.59*dot(side,sourceDirection),.8*seed.x-.4);
    }
    local=position.xy;
    alpha=amount*border*mix(.94,.96,flake)*smoothstep(.75,2.7,depth);
    alpha*=1.-smoothstep(19.,52.,depth);
    gl_Position=projectionMatrix*eye;
  }
`;
const fragment = /* glsl */ `
  varying vec3 weatherRay;
  ${windowRays}
  uniform vec3 snowTint, horizon;
  varying vec3 reflection;
  varying vec2 highlight;
  varying vec2 local;
  varying float alpha, flake;
  void main(){
    if(!throughGlass(cameraPosition,weatherRay,1.,vec3(0.)))discard;
    float shape=1.-smoothstep(.08,1.,dot(local,local));
    if(flake>.5){
      gl_FragColor=vec4(vec3(.92,.97,1.)*snowTint,shape*alpha);
    }else{
      // Keep most of the background visible. Only the narrow reflected
      // highlight and the tapering edge scatter much light into the eye.
      vec2 d=(local-highlight)*vec2(2.15,1.);
      float spec=1.-smoothstep(.02,1.,dot(d,d));
      float rim=smoothstep(.16,.7,abs(local.x));
      vec3 color=horizon*(.11+.85*rim+1.08*spec)+reflection*(.09+2.1*spec);
      gl_FragColor=vec4(color,shape*alpha*(.45+.55*spec+.16*rim));
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createPrecipitation(sky: Daylight) {
  const { weather } = sky;
  const sheets = createRainSheets(sky);
  const snowTint = new Vector3();
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const random = randomStream(369);
  const seeds = Float32Array.from({ length: 4 * count.high }, random);
  const activeSeeds = new InstancedBufferAttribute(
    new Float32Array(seeds.length),
    4,
  );
  geometry.setAttribute("seed", activeSeeds);
  // Compact only when the mix changes. Preserve the original prefix and
  // blending order at every quality, including overlapping rain and snow.
  let limit = -1,
    drops = false,
    flakes = false;
  function selectSeeds(size: number) {
    const { rain, snow } = weather.current;
    if (size === limit && drops === rain > 0.001 && flakes === snow > 0.001)
      return;
    drops = rain > 0.001;
    flakes = snow > 0.001;
    limit = size;
    let n = 0;
    if ((drops || flakes) && limit) {
      for (let j = 0; j < 4 * limit; j += 4) {
        if (seeds[j + 3] >= flakeThreshold ? flakes : drops)
          activeSeeds.setXYZW(
            n++,
            seeds[j],
            seeds[j + 1],
            seeds[j + 2],
            seeds[j + 3],
          );
      }
      activeSeeds.needsUpdate = true;
    }
    geometry.instanceCount = n;
  }
  const meshes = windows.map(({ box, zone }) => {
    const court = zone === "court";
    // Keep whole wind repeats. The window mask clips the surplus where
    // the atrium volume extends into the wider range.
    const span = new Vector3(court ? 64 : 32, 64, 32);
    const origin = box.getCenter(new Vector3()).setY(-32);
    if (court) origin.set(origin.x - span.x / 2, origin.y, box.max.z);
    else origin.set(box.max.x, origin.y, box.max.z - span.z);
    // Centre the dense layer on the pane. Its height divides the 64 m
    // fall cycle so particles wrap without jumping.
    const nearSpan = span
      .clone()
      .setY(16)
      .setComponent(court ? 2 : 0, 8);
    const nearOrigin = origin
      .clone()
      .setY((box.min.y + box.max.y - nearSpan.y) / 2);
    const material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...sheets.uniforms,
        origin: { value: origin },
        span: { value: span },
        nearOrigin: { value: nearOrigin },
        nearSpan: { value: nearSpan },
        snowTint: { value: snowTint },
        sourceDirection: { value: sky.lightDirection },
      },
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = zone + ":precipitation";
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.5; // After the cloud composite, before the glass.
    return mesh;
  });
  let warm = false;
  return {
    meshes,
    sheets: sheets.mesh,
    update(view: FacilityView, effects: GraphicsSettings["effects"]) {
      sheets.update(view.exterior, effects);
      const { night } = sky;
      snowTint.set(1 - night * 0.78, 1 - night * 0.71, 1 - night * 0.53);
      // A zero-instance first submission prepares the shared program with
      // the other exterior materials without drawing a single dry particle.
      selectSeeds(count[effects]);
      const active = geometry.instanceCount > 0 || (!warm && effects !== "off");
      for (let i = 0; i < meshes.length; i++) {
        const { zone, box } = windows[i];
        const mesh = meshes[i];
        mesh.visible = active && view.seesBox(zone, box);
        if (mesh.visible) warm = true;
      }
    },
    dispose() {
      sheets.dispose();
      geometry.dispose();
      for (const mesh of meshes) mesh.material.dispose();
    },
  };
}
