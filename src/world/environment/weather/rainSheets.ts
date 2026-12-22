import {
  BackSide,
  CylinderGeometry,
  DataTexture,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  RepeatWrapping,
  RGFormat,
  ShaderMaterial,
} from "three";
import type { GraphicsSettings } from "@/engine/rendering/settings";
import { randomStream } from "@/world/summit/architecture/geometry";
import type { Daylight } from "../sky/Daylight";
import { windowRays, windowUniforms } from "../windowRays";
import { WATER_Y, windowX, windowZ } from "../terrain/grid";
import { rainSpeeds } from "./Weather";

// Red holds tapered trails. Green is independent noise sampled at much
// larger scales for the changing density of a shower across the basin.
function rainTexture() {
  const width = 512,
    height = 256;
  const data = new Uint8Array(width * height * 2);
  const random = randomStream(1937);
  for (let i = 1; i < data.length; i += 2) data[i] = 256 * random();
  for (let i = 0; i < 5600; i++) {
    const x = Math.floor(width * random()),
      y = Math.floor(height * random());
    const length = 4 + Math.floor(19 * random());
    const strength = 80 + 175 * random();
    for (let j = 0; j < length; j++) {
      const at = 2 * (x + ((y + j) % height) * width);
      const t = (j + 0.5) / length;
      data[at] = Math.max(data[at], strength * 4 * t * (1 - t));
    }
  }
  const tile = new DataTexture(data, width, height, RGFormat);
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.generateMipmaps = true;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.magFilter = LinearFilter;
  tile.needsUpdate = true;
  return tile;
}

const vertex = /* glsl */ `
  varying vec3 weatherRay;
  uniform vec4 rainTravel, rainSpeeds, clouds;
  uniform float windSpeed;
  varying vec3 trail, band;
  void main(){
    vec4 world=modelMatrix*instanceMatrix*vec4(position,1.);
    vec2 wind=vec2(1.,.25);
    float outer=step(200.,instanceMatrix[0].x);
    float slope=windSpeed/mix(rainSpeeds.w,rainSpeeds.z,outer);
    vec2 projected=world.xz+wind*slope*world.y;
    // The larger drops remain visible at distance. Four texture repeats
    // per 64 m keep the trails short and the distance wrap seamless.
    float tangent=dot(wind,vec2(normal.z,-normal.x));
    trail.x=uv.x*mix(12.,27.,outer);
    trail.z=slope*tangent/60.;
    trail.y=(world.y+mix(rainTravel.w,rainTravel.z,outer))/16.;
    // Cloud travel wraps at 16. Each octave drifts by whole tile repeats.
    band=vec3(projected/4320.-wind*(.5*clouds.w),world.y);
    weatherRay=world.xyz-cameraPosition;
    gl_Position=projectionMatrix*viewMatrix*world;
  }
`;

const fragment = /* glsl */ `
  varying vec3 weatherRay;
  ${windowRays}
  uniform sampler2D tile;
  uniform vec4 motion, clouds;
  uniform vec3 horizon, rainLight;
  varying vec3 trail, band;
  void main(){
    if(!throughGlass(cameraPosition,weatherRay,1.,vec3(0.)))discard;
    // Interpolate slope and height separately to avoid kinks along the
    // diagonals of the tall quads. Limit shear high in the cloud deck.
    float y=band.z;
    float shear=y*inversesqrt(1.+y*y*.000055);
    float streak=texture2D(tile,vec2(trail.x+trail.z*shear,trail.y)).r;
    float noise=.64*texture2D(tile,band.xy*.5).g+.36*texture2D(tile,band.xy).g;
    float density=smoothstep(.15,.83,noise);
    float envelope=smoothstep(${WATER_Y}.,-10.,y)
      *(1.-smoothstep(clouds.y*.49,clouds.y,y));
    float alpha=motion.z*envelope*(.15+.82*density);
    vec3 light=horizon*(.46+1.1*streak)+rainLight*(.025+.42*streak);
    gl_FragColor=vec4(light,alpha*(.09+.365*streak));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createRainSheets(sky: Daylight) {
  const { weather } = sky;
  const tile = rainTexture();
  const uniforms = {
    ...windowUniforms,
    motion: { value: weather.motion },
    rainTravel: { value: weather.rainTravel },
    rainSpeeds: { value: rainSpeeds },
    windSpeed: { value: 0 },
    horizon: sky.uniforms.horizon,
    rainLight: { value: sky.rainLight },
  };
  const geometry = new CylinderGeometry(1, 1, 1, 96, 1, true);
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    side: BackSide,
    depthWrite: false,
    uniforms: {
      ...uniforms,
      clouds: { value: weather.clouds },
      tile: { value: tile },
    },
  });
  const mesh = new InstancedMesh(geometry, material, 2);
  mesh.name = "rain:sheets";
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = -0.75; // Between the cloud composite and local drops.
  // Concentric curtains stay fixed in the world as the player walks between
  // windows. Draw back to front, with just the closer sheet on Low.
  const curtain = (radius: number) =>
    new Matrix4()
      .makeScale(radius, 780 - WATER_Y, radius)
      .setPosition(windowX, (780 + WATER_Y) / 2, windowZ - 10);
  const near = curtain(110),
    far = curtain(275);
  mesh.setMatrixAt(1, near);
  let warm = false;
  mesh.count = 0;
  return {
    mesh,
    uniforms,
    update(exterior: boolean, effects: GraphicsSettings["effects"]) {
      uniforms.windSpeed.value = weather.current.wind * 0.5;
      const enabled = exterior && effects !== "off";
      const layers =
        enabled && weather.current.rain > 0.001
          ? effects === "low"
            ? 1
            : 2
          : 0;
      mesh.visible = enabled && (!warm || layers > 0);
      if (!mesh.visible) return;
      warm = true;
      if (mesh.count !== layers) {
        mesh.setMatrixAt(0, layers === 2 ? far : near);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.count = layers;
      }
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      tile.dispose();
    },
  };
}
