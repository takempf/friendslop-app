import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import { GRAVITY } from "@/constants/physics";

const particles = 24;
export const sprayLifetime = 0.32;

// The cone follows the mirror direction at the hit, in world space.
// Orient the normal towards the shooter even on the inside of a sheet.
export function impactSpray(
  id: string,
  incoming: [number, number, number],
  outward: [number, number, number],
  surface: unknown,
) {
  const reflected = new Vector3(...incoming).normalize();
  const normal = new Vector3(...outward).normalize();
  if (!reflected.lengthSq()) return;
  if (!normal.lengthSq()) normal.copy(reflected).negate();
  if (normal.dot(reflected) > 0) normal.negate();
  reflected.reflect(normal);
  let seed = 0;
  for (let i = 0; i < id.length; i++)
    seed = Math.imul(seed, 31) + id.charCodeAt(i);
  const material = surface === "steel" ? 2 : surface === "plywood" ? 1 : 0;
  return { normal, reflected, material, seed: seed & 0xffff };
}

const vertexShader = /* glsl */ `
  attribute vec4 pointAge, normalSeed, reflectionMaterial;
  varying vec2 coord;
  varying vec4 tint;
  varying float softness;

  vec3 random3(float i) {
    vec3 p = fract(vec3(i, mod(normalSeed.w,256.),floor(normalSeed.w/256.)) * vec3(.1031,.103,.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy+p.yxx)*p.zyx);
  }
  void main() {
    float i = float(gl_InstanceID % ${particles});
    vec3 r = random3(i);
    vec3 s = random3(i+37.);
    bool metal = reflectionMaterial.w > 1.5;
    bool wood = reflectionMaterial.w == 1.;
    bool dust = i < (metal ? 2. : 6.);
    bool spark = metal && !dust;
    float t = pointAge.w + .008;
    float life = dust ? .12+.13*s.y : (spark ? .065+.125*s.y : .13+.19*s.y);
    float fade = 1.-t/life;
    gl_Position = vec4(2.,2.,2.,1.);
    if (fade <= 0.) return;

    vec3 n = normalSeed.xyz, reflected = reflectionMaterial.xyz;
    vec3 u = normalize(cross(abs(reflected.y)<.95 ? vec3(0.,1.,0.) : vec3(1.,0.,0.), reflected));
    float angle = 6.283*r.x;
    vec3 radial = cos(angle)*u + sin(angle)*cross(reflected,u);
    float spread = dust ? .08 : (spark ? .11 : (wood ? .21 : .16));
    vec3 dir = reflected + radial * spread * r.y;
    // At grazing angles keep the outer edge of the cone above the surface.
    dir = normalize(dir - n * min(0.,dot(dir,n)));
    float speed = (dust ? 5. : (spark ? 12. : (wood ? 5. : 6.)))*(.38+r.z);
    float drag = dust ? 8. : 2.;
    float decay = exp(-drag*t);
    float gravity = dust ? -1. : ${GRAVITY.toFixed(3)};
    vec3 p = pointAge.xyz + n*.012 + dir*(speed*(1.-decay)/drag);
    p.y += .5*gravity*t*t;
    vec4 eye = viewMatrix * vec4(p,1.);
    coord = position.xy;
    softness = dust ? 1. : (spark ? .45 : .08);
    // Project the velocity so a streak viewed end-on foreshortens.
    vec3 v = mat3(viewMatrix)*(dir*(speed*decay)+vec3(0.,gravity*t,0.));
    vec2 travel = v.xy + eye.xy*v.z/max(.01,-eye.z);
    float rate = length(travel);
    vec2 axis = rate>.001 ? travel/rate : vec2(cos(angle),sin(angle));
    float width, extent;
    if (dust) {
      width = (.016+.075*(1.-decay))*(.64+.56*s.x);
      extent = width+.021*rate;
      vec3 powder = wood ? vec3(.78,.52,.28) : vec3(.76,.74,.71);
      tint = vec4(powder*(.46+.65*r.z), .34*fade*fade);
    } else {
      width = (spark ? .0035 : (wood ? .0038 : .005))*(.75+s.x);
      extent = width + rate*(spark ? .009 : (wood ? .0045 : .0025));
      if (!spark) {
        float spin = (s.z-.5)*(.16+12.*t);
        axis = cos(spin)*axis + sin(spin)*vec2(-axis.y,axis.x);
      }
      vec3 chip = wood ? vec3(.53,.27,.095) : vec3(.34,.315,.29);
      vec3 hot = mix(vec3(1.,.16,.012),vec3(1.9,1.15,.42),fade*fade);
      tint = vec4(spark ? hot : chip*(.24+1.18*r.z), min(1.,fade*3.));
    }
    eye.xy += (vec2(axis.y,-axis.x)*coord.x*width + axis*coord.y*extent)*min(1.,fade*4.);
    gl_Position = projectionMatrix * eye;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 coord;
  varying vec4 tint;
  varying float softness;
  void main() {
    float coverage = 1.-smoothstep(1.-softness,1.,dot(coord,coord));
    if (softness>.9) coverage *= coverage;
    vec3 color = tint.rgb;
    if (softness<.1) {
      // Broken chips have a pointed edge and a darker split face.
      float ridge = coord.x-.2*coord.y;
      float edge = max(1.25*abs(ridge)+.57*abs(coord.y),abs(coord.y+.34*coord.x));
      coverage = 1.-smoothstep(.82,1.,edge);
      color *= mix(.52,1.,smoothstep(-.12,.12,ridge));
    }
    gl_FragColor = vec4(color,tint.a*coverage);
    #include <colorspace_fragment>
  }
`;

// One instance group per active impact. No particle bodies or per-particle
// frame updates, even during automatic fire.
export class ImpactParticles extends Mesh<
  InstancedBufferGeometry,
  ShaderMaterial
> {
  private readonly pointAge: InstancedBufferAttribute;
  private readonly normalSeed: InstancedBufferAttribute;
  private readonly reflectionMaterial: InstancedBufferAttribute;
  constructor(capacity: number) {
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
    const attribute = (name: string) => {
      const data = new InstancedBufferAttribute(
        new Float32Array(capacity * 4),
        4,
        false,
        particles,
      );
      geometry.setAttribute(name, data);
      return data;
    };
    this.pointAge = attribute("pointAge");
    this.normalSeed = attribute("normalSeed");
    this.reflectionMaterial = attribute("reflectionMaterial");
    this.name = "range:particles";
    this.frustumCulled = false;
    geometry.instanceCount = 0;
  }

  begin() {
    this.geometry.instanceCount = 0;
  }

  emit(
    point: Vector3,
    age: number,
    spray: NonNullable<ReturnType<typeof impactSpray>>,
  ) {
    const { normal, reflected, material, seed } = spray;
    const i = this.geometry.instanceCount / particles;
    this.pointAge.setXYZW(i, point.x, point.y, point.z, age);
    this.normalSeed.setXYZW(i, normal.x, normal.y, normal.z, seed);
    this.reflectionMaterial.setXYZW(
      i,
      reflected.x,
      reflected.y,
      reflected.z,
      material,
    );
    this.geometry.instanceCount += particles;
  }

  finish() {
    this.visible = this.geometry.instanceCount > 0;
    if (this.visible)
      this.pointAge.needsUpdate =
        this.normalSeed.needsUpdate =
        this.reflectionMaterial.needsUpdate =
          true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
