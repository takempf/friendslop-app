import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import type { Blast } from "./blast";
import type { PropWorld } from "./PropWorld";
import { POOL } from "@/constants/lab";

// Reuse each burst's two attributes for the entire effect. Draw the spill,
// smoke along each jet, the flash itself and then the incandescent fragments.
const jets = 11;
const smokeLayers = 3;
const sparksPerJet = 9;
const particles = 1 + jets * (smokeLayers + 1 + sparksPerJet);
const lifetime = 1.3;
// Seconds from rupture. The flash, projected light and jet cores cool
// together. Only soot and a few ballistic embers outlive the pressure front.
const flashEnd = 0.1;
const vertexShader = /* glsl */ `
  attribute vec4 burst;
  attribute vec4 vent;
  varying vec2 coord;
  varying vec2 ground;
  varying vec3 phase;
  varying vec2 smokeProfile;

  vec3 random3(float i) {
    vec3 p = fract(vec3(i, mod(vent.w,256.),floor(vent.w/256.)) * vec3(.1031,.103,.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy+p.yxx)*p.zyx);
  }
  void main() {
    int i = gl_InstanceID % ${particles};
    float t = burst.w;
    coord = position.xy;
    gl_Position = vec4(2.,2.,2.,1.);
    if (i == 0) {
      // Brief flash on the slab without changing the room's light count.
      if (t>${flashEnd}) return;
      ground = burst.xz + coord * vec2(4.8,-4.8);
      float intensity = 1.-smoothstep(.5,2.7,abs(burst.y));
      phase = vec3(t, intensity, -1.);
      gl_Position = projectionMatrix * viewMatrix * vec4(ground.x,.006,ground.y,1.);
      return;
    }
    // Each layer traverses the same jets so gas, flame and splinters
    // inherit the same vent, direction, strength and ignition time.
    int layer = (i-1) / ${jets};
    float k = float((i-1) % ${jets});
    vec3 style = random3(0.);
    if (k >= 7.+floor(5.*style.z)) return;
    vec3 b = random3(k + 199.);
    t -= k==0. ? 0. : .009*b.y;
    if (t<0.) return;
    float a = style.x*6.283 + 2.4*k + 1.3*b.z;
    float lift = k==1. ? 2.9 : (k<4. ? b.x*.28 : .18+1.35*b.x);
    vec3 ray = vec3(cos(a),lift,sin(a));
    if (k==0.) ray = vent.xyz + .32*ray;
    // Let floor-level bursts fan out over the slab.
    ray.y = max(ray.y, -.075 - max(0.,burst.y-.46)*.32);
    ray = normalize(ray);
    float reach = (1.9 + 1.8*b.z + style.y*.48) * (k<2. ? 1.2 : 1.);
    vec3 r = random3(float(i));
    vec4 eye = viewMatrix * vec4(burst.xyz, 1.);
    mat3 camera = mat3(viewMatrix);
    if (layer <= ${smokeLayers}) {
      float front = 1.-exp(-60.*t);
      vec3 path = camera * (ray*reach*front + vec3(0.,1.8*t,0.));
      vec2 axis = path.xy*(-eye.z) + eye.xy*path.z;
      axis /= max(length(axis),.001);
      float width = (.32+.52*b.x)*front;
      if (layer == ${smokeLayers}) {
        if (t>.15) return;
        eye.xyz += path*(.5+.5*coord.y);
        eye.xy += vec2(axis.y,-axis.x)*(width + t*1.9)*coord.x;
        phase = vec3(t, b.y, 1.);
      } else {
        // Sample the base, middle and leading edge of the actual flame.
        // Drift starts with zero velocity so each parcel inherits the
        // local jet velocity before drag and buoyancy take over.
        float s = (float(layer)+.4+.3*(r.x-.5))/float(${smokeLayers});
        // Thin tips disperse first. Cull them before rasterization.
        float life = (.83+.47*r.y)*(1.-.42*s);
        if (t>life) return;
        float drift = t-front/60.;
        float coast = 1.-exp(-4.*drift);
        vec3 flow = ray*(reach*s*.28*coast);
        flow.y += drift*(1.1+.95*r.z);
        flow += (r-.5)*coast*.55;
        eye.xyz += s*path + camera*flow;
        // Stretch along the projected jet, then roll out into rounder
        // billows. A jet viewed end-on stays round throughout.
        float radius = (.34+.59*width)*(1.-.83*s)+(.31+.36*s)*coast+.4*drift;
        float stretch = .22*abs(dot(path.xy,axis))*exp(-3.6*drift);
        eye.xy += radius*coord + axis*dot(coord,axis)*stretch;
        float density = .43+s*(.24-.45*coast);
        smokeProfile = vec2(s,density*(1.-smoothstep(.1,life,t)));
        phase = vec3(t, r.y, 0.);
      }
    } else {
      t -= r.z*.014;
      if (t<0. || t>.12+.36*r.z) return;
      // The hot splinters outrun the gas and fall away under gravity.
      vec3 v = (ray + (random3(float(i)+300.)-.5)*(.14+.55*r.y)) *
               (reach*(6.+13.*r.x));
      float drag = exp(-8.*t);
      vec3 delta = v*((1.-drag)/8.);
      delta.y -= 4.905*t*t;
      vec2 velocity = (camera*(drag*v-vec3(0.,9.81*t,0.))).xy;
      vec2 axis = velocity/max(length(velocity),.001);
      eye.xyz += camera * delta;
      eye.xy += coord.x*vec2(axis.y,-axis.x)*(.007+.014*r.y*r.y)
              + coord.y*(velocity*(.003+.009*r.y)+.016*axis);
      phase = vec3(t, r.z, 2.);
    }
    gl_Position = projectionMatrix * eye;
  }`;

const fragmentShader = /* glsl */ `
  varying vec2 coord;
  varying vec2 ground;
  varying vec3 phase;
  varying vec2 smokeProfile;
  float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.103,.0973));
    q += dot(q,q.yzx + 33.33);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  float turbulence(vec2 p) {
    return .54*noise(p) + .28*noise(p*2.4) + .13*noise(p*6.) + .05*noise(p*13.);
  }
  vec3 fire(float heat) {
    return mix(vec3(1.65,.093,.004), vec3(2.7,1.8,.66), heat*heat*heat);
  }
  void main() {
    float t=phase.x, seed=phase.y, d=dot(coord,coord);
    float flash = 1.-smoothstep(.022,${flashEnd},t);
    if(phase.z<-.5) {
      vec2 pool = abs(ground - vec2(${POOL.x.toFixed(2)}, ${POOL.z.toFixed(2)}));
      if(pool.x < ${POOL.halfX.toFixed(2)} && pool.y < ${POOL.halfZ.toFixed(2)}) discard;
      float spill = seed*flash*pow(max(0.,1.-d),3.);
      gl_FragColor=vec4(2.3,.36,.032,.86*spill);
    } else if(phase.z>1.5) {
      float fade=1.-smoothstep(.035,.12+.36*seed,t);
      float streak=max(0.,1.-d)*(.75+.8*coord.y);
      float heat=fade*(.38+.62*seed)*(.5+.5*flash);
      gl_FragColor=vec4(2.,.085+.82*heat*heat,.14*heat,fade*streak);
    } else if (phase.z>.5) {
      // A white-hot narrow spine, ragged incandescent edges and a slower
      // trail of soot. Advect the noise out of the vent along the jet.
      float s = .5 + .5*coord.y;
      float n = turbulence(vec2(coord.x*3.4 + 45.*seed, s*6.-t*22.));
      float w = 1.-s;
      float edge = abs(coord.x + .38*(n-.5)*s) + .59*(.5-n);
      float plume = 1.-smoothstep(.18*w,.71*w+.11,edge);
      float spine = 1.-smoothstep(.015,.25*w+.05,abs(coord.x));
      float heat = flash * clamp(.87-.31*s+.82*(n-.5)+.42*spine,0.,1.);
      float fade = smoothstep(.0,.14,s)*(1.-smoothstep(.78,1.,s)) * (1.-smoothstep(.046,.105+.045*seed,t));
      vec3 soot = vec3(.12,.094,.08)*(.22+n*n);
      gl_FragColor=vec4(mix(soot,fire(heat),heat*heat),plume*fade*(.63+.36*heat));
    } else {
      if(d>1.) discard;
      float s = smokeProfile.x;
      vec2 p = coord * 3. + vec2(37.*seed, -2.*t);
      float n = turbulence(p);
      float cloud = 1.-smoothstep(.03,.88,d+.81*(.5-n));
      float heat = flash * clamp(1.12-.49*d+1.14*(n-.5)-.19*seed-.55*s,0.,1.);
      vec3 smoke = vec3(.085,.081,.077)*(.32+n*n+.31*coord.y);
      float density = mix(smokeProfile.y, 1.-smoothstep(.19,.77,s), flash);
      gl_FragColor=vec4(mix(smoke,fire(heat),heat*heat),cloud*density);
    }
    #include <colorspace_fragment>
  }`;

export class BlastEffects extends Mesh<
  InstancedBufferGeometry,
  ShaderMaterial
> {
  private active = new Map<number, Blast & { age: number }>();
  private vents: InstancedBufferAttribute;
  private bursts: InstancedBufferAttribute;

  constructor(count: number) {
    const plane = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(plane.index);
    geometry.setAttribute("position", plane.attributes.position);
    super(
      geometry,
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.bursts = new InstancedBufferAttribute(
      new Float32Array(count * 4),
      4,
      false,
      particles,
    );
    this.vents = new InstancedBufferAttribute(
      new Float32Array(count * 4),
      4,
      false,
      particles,
    );
    geometry.setAttribute("burst", this.bursts);
    geometry.setAttribute("vent", this.vents);
    geometry.instanceCount = 0;
    this.name = "props:blasts";
    this.frustumCulled = false;
    // Compile once with the scene instead of stalling on the first hit.
    this.onAfterRender = () => {
      if (!this.active.size) this.visible = false;
    };
  }
  ignite(blast: Blast) {
    // Start just into the flash so even the first frame has some volume.
    this.active.set(blast.id, { ...blast, age: 0.018 });
  }
  update(dt: number, state: PropWorld) {
    if (!this.active.size) return;
    let index = 0;
    for (const [id, p] of this.active) {
      if (!state.parts[id].broken || p.age >= lifetime) {
        this.active.delete(id);
        continue;
      }
      const { origin, vent } = p;
      this.bursts.setXYZW(index, origin.x, origin.y, origin.z, p.age);
      this.vents.setXYZW(index, vent.x, vent.y, vent.z, p.seed);
      index++;
      p.age += dt;
    }
    this.visible = index > 0;
    this.geometry.instanceCount = index * particles;
    this.bursts.needsUpdate = this.vents.needsUpdate = true;
  }
}
