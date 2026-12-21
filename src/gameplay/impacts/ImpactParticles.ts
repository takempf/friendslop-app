import {
  DataTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  Float32BufferAttribute,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  type Camera,
  type Object3D,
  Vector2,
  Vector3,
} from "three";
import { gameConfig } from "@/config";
import { GRAVITY } from "@/constants/physics";
import { cosmeticCount } from "@/engine/rendering/effects";
import { grainField } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";
import {
  impactSeed,
  isStone,
  type ImpactSurface,
} from "@/gameplay/impacts/impactSurface";
import { stoneImpact, type WeaponId } from "@/gameplay/equipment/weapons";

const billows = 6;
const plume = 10;
const chips = 48;
const splinters = 36;
const standardParticles = 24;
const particles = billows + plume + chips;
const eyePoint = new Vector3();
const debrisLifetime = 0.8;
const dustLifetime = 2.55;
// Precompute ½gt² for the full lifetime. Airborne fines settle under
// 1.2% of world gravity, about 38 cm by the time the last billow clears.
const dustFall = 0.5 * GRAVITY * 0.012 * dustLifetime ** 2;
export const sprayMaterial: Record<ImpactSurface, number> = {
  concrete: 0,
  stone: 5,
  plywood: 1,
  steel: 2,
  glass: 3,
  soft: 6,
  obsidian: 4,
};

// The cone follows the mirror direction at the hit, in world space.
// Orient the normal towards the shooter even on the inside of a sheet.
export function impactSpray(
  id: string,
  incoming: [number, number, number],
  outward: [number, number, number],
  surface: ImpactSurface = "concrete",
  weapon: WeaponId = "falcon9",
) {
  const reflected = new Vector3(...incoming).normalize();
  const normal = new Vector3(...outward).normalize();
  if (!reflected.lengthSq()) return;
  if (!normal.lengthSq()) normal.copy(reflected).negate();
  if (normal.dot(reflected) > 0) normal.negate();
  reflected.reflect(normal);
  const material = sprayMaterial[surface];
  const stone = isStone(surface);
  const wood = surface === "plywood";
  const lifetime = stone ? dustLifetime : wood ? debrisLifetime : 0.32;
  const count = stone ? particles : wood ? splinters : standardParticles;
  // Both physical chunks and fine chips get smaller on glancing hits.
  const impact = stoneImpact(weapon);
  const incidence = normal.dot(reflected);
  return {
    normal,
    reflected,
    surface,
    material,
    seed: impactSeed(id),
    lifetime,
    count,
    chunks: impact.chunks,
    kick: impact.kick,
    scale: impact.diameter * Math.cbrt(0.3 + 0.7 * incidence),
    rebound: 0.2 + 0.5 * incidence,
    spread: 0.4 + 0.6 * incidence,
  };
}

const shapes = /* glsl */ `
  const int CLOUD = 0, PUFF = 1, SPARK = 2, CHIP = 3, SPLINTER = 4, SHARD = 5;
`;

// Plumes overlap heavily at close range. Bake ten units of the four noise
// octaves into a repeating single-channel map, then scroll through it.
function dustNoise() {
  const size = 256;
  const field = grainField(
    size,
    [
      [10, 0.54],
      [24, 0.28],
      [60, 0.13],
      [130, 0.05],
    ],
    randomStream(851),
  );
  const pixels = Uint8Array.from(field, (n) => Math.round((n + 0.5) * 255));
  const texture = new DataTexture(pixels, size, size, RedFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = /* glsl */ `
  ${shapes}
  uniform float chipLimit;
  attribute vec4 pointAge, normalSeed, reflectionMaterial, ejection;
  attribute float billowWeight;
  varying vec2 coord;
  varying vec4 tint;
  flat out int shape;
  varying vec3 cloud;

  vec3 random3(float i) {
    vec3 p = fract(vec3(i, mod(normalSeed.w,256.),floor(normalSeed.w/256.)) * vec3(.1031,.103,.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy+p.yxx)*p.zyx);
  }

  // A broad cloud stays at the break. Stagger the faster parcels along
  // the mirror ray so even a single shot draws a continuous angled plume.
  void stoneDust(float i, float t, vec3 r, vec3 s, bool obsidian) {
    // All parcels share one size and a small deflection for the whole shot.
    vec3 variation = random3(173.);
    float dustScale = .66*ejection.x*mix(.82,1.18,variation.x);
    bool jet = i >= ${billows}.;
    if (!jet && billowWeight == 0.) return;
    float along = jet ? (i-${billows}.+.5+.36*(s.z-.5))/${plume}. : 0.;
    // Let the thin tip clear just ahead of the billows at the wall.
    float life = ${dustLifetime} * (.9+.1*s.y) * (1.-.095*along);
    if (t >= life) return;
    vec3 n = normalSeed.xyz;
    vec3 ray = reflectionMaterial.xyz;
    vec3 across = normalize(cross(abs(ray.y)<.95 ? vec3(0.,1.,0.) : vec3(1.,0.,0.),ray));
    float turn = 6.283*variation.y;
    ray += .09*sqrt(variation.z)*(cos(turn)*across + sin(turn)*cross(ray,across));
    ray = normalize(ray - n*min(0.,dot(ray,n)));
    float burst = 1.-exp(-10.*(t+.008));
    float phase = t/life;
    vec3 delta;
    if (jet) {
      // Only the billows push along the normal. Add crosswise turbulence
      // without steering individual parcels away from the common axis.
      vec3 jitter = r-.5;
      jitter -= ray*dot(jitter,ray);
      delta = burst*(ray*(1.95*along) + jitter*.32*along*(1.-along));
    } else {
      delta = n*(.04+.12*burst) + (r-.5)*(.36*burst+.09*phase);
    }
    delta *= dustScale;
    // All parcels from the same hit fall together, independent of their
    // individual fade times. Stop them at the floor on a low-angle hit.
    float age = t/${dustLifetime};
    delta.y += ${dustFall}*age*age;
    delta += n*max(0.,dustScale*(jet ? .024 : .045)-dot(delta,n));
    vec4 origin = viewMatrix * vec4(pointAge.xyz,1.);
    vec4 eye = origin + vec4(mat3(viewMatrix)*delta,0.);
    if (eye.z > -.08) return;

    // Project the world ray through the impact once for the whole plume.
    // Parallax from a wandering parcel mustn't steer the streak.
    vec3 dir = mat3(viewMatrix)*ray;
    vec2 path = (dir.xy*(-origin.z)+origin.xy*dir.z)/max(.01,length(origin.xyz));
    float rate = length(path);
    vec2 axis = path/max(.001,rate);
    float width = jet ? .045+.125*burst : .075+.275*burst;
    width *= (.82+.38*s.x)*(1.+.35*phase);
    float stretch = jet ? rate*(.05+.21*burst)*(1.-.55*phase) : 0.;
    vec2 offset = dustScale*(coord*width + axis*dot(coord,axis)*stretch);
    eye.xy += offset;
    float density = .66*(jet ? .56 : .41)*(1.-smoothstep(.06,life,t));
    if (!jet && billowWeight != 1.) density = 1.-pow(1.-density,billowWeight);
    vec3 powder = obsidian ? vec3(.21,.245,.3) : vec3(.77,.74,.69);
    powder *= .57+.63*r.z;
    tint = vec4(powder,density*smoothstep(.08,.45,-eye.z));
    // Fade the billboard into the surface instead of slicing it in half.
    float clearance = dot(n,delta)+dot((mat3(viewMatrix)*n).xy,offset);
    cloud = vec3(43.*s.z, -1.2*phase, clearance/dustScale);
    shape = CLOUD;
    gl_Position = projectionMatrix * eye;
  }

  void main() {
    float i = float(gl_VertexID / 4);
    bool obsidian = reflectionMaterial.w == ${sprayMaterial.obsidian}.;
    bool rock = reflectionMaterial.w == ${sprayMaterial.stone}.;
    bool stone = rock || reflectionMaterial.w == ${sprayMaterial.concrete}. || obsidian;
    bool wood = reflectionMaterial.w == ${sprayMaterial.plywood}.;
    gl_Position = vec4(2.,2.,2.,1.);
    coord = position.xy;
    // The second group blends stone dust over all fragments. Skip it for
    // the other materials even when they share a batch with stone.
    if (i >= ${chips}.) {
      if (stone) stoneDust(i-${chips}.,pointAge.w,random3(i),random3(i+73.),obsidian);
      return;
    }
    bool debris = stone || wood;
    // A simultaneous stone hit expands the draw range for the whole batch.
    float limit = stone ? chipLimit*min(1.,.8*ejection.x) : round(chipLimit*${splinters}./${chips}.);
    if (i >= (debris ? limit : ${standardParticles}.) || pointAge.w >= ${debrisLifetime}) return;
    vec3 r = random3(i);
    vec3 s = random3(i+73.);
    float t = pointAge.w + .008;
    bool metal = reflectionMaterial.w == ${sprayMaterial.steel}.;
    bool glass = reflectionMaterial.w == ${sprayMaterial.glass}.;
    bool dust = !debris && !glass && i < (metal ? 2. : 6.);
    bool spark = metal && !dust;
    float life = dust ? .12+.13*s.y : (spark ? .065+.125*s.y : .13+.19*s.y);
    if (debris) life = ${debrisLifetime}*(.6+.4*s.y);
    float fade = 1.-t/life;
    if (fade <= 0.) return;

    vec3 n = normalSeed.xyz, reflected = reflectionMaterial.xyz;
    vec3 basis = debris ? n : reflected;
    vec3 u = normalize(cross(abs(basis.y)<.95 ? vec3(0.,1.,0.) : vec3(1.,0.,0.), basis));
    float angle = 6.283*r.x;
    vec3 radial = cos(angle)*u + sin(angle)*cross(basis,u);
    vec3 dir;
    float speed, drag;
    // Fine chips scatter more widely than the large pieces on a square
    // hit, but follow the bullet along the face on a grazing strike.
    if (stone) {
      vec3 tangent = reflected - n*dot(reflected,n);
      dir = tangent + n*ejection.z + radial*1.55*ejection.w*ejection.w*sqrt(r.y);
      speed = (2.6+5.8*r.z)*ejection.x;
      drag = 3.4;
    } else if (wood) {
      // Sample the full range even on low settings. Most shavings lose
      // momentum near the surface, a few carry well past the main spray.
      float reach = (mod(i,6.)+r.z)/6.;
      dir = .75*reflected + .2*n + radial*mix(1.2,.65,reach)*sqrt(r.y);
      speed = 1.1+8.4*reach*reach;
      drag = mix(4.8,2.,reach);
    } else if (glass) {
      dir = reflected + radial*.72*sqrt(r.y);
      speed = 1.6+5.2*r.z;
      drag = 3.2;
    } else {
      float spread = dust ? .08 : (spark ? .11 : .16);
      dir = reflected + radial * spread * r.y;
      speed = (dust ? 5. : (spark ? 12. : 6.))*(.38+r.z);
      drag = dust ? 8. : 2.;
    }
    // At grazing angles keep the outer edge of the cone above the surface.
    dir = normalize(dir - n * min(0.,dot(dir,n)));
    float decay = exp(-drag*t);
    float gravity = dust ? -1. : ${GRAVITY.toFixed(3)};
    vec3 p = pointAge.xyz + n*.012 + dir*(speed*(1.-decay)/drag);
    p.y += .5*gravity*t*t;
    vec4 eye = viewMatrix * vec4(p,1.);
    // Project the velocity so a streak viewed end-on foreshortens.
    vec3 v = mat3(viewMatrix)*(dir*(speed*decay)+vec3(0.,gravity*t,0.));
    vec2 travel = v.xy + eye.xy*v.z/max(.01,-eye.z);
    float rate = length(travel);
    vec2 axis = rate>.001 ? travel/rate : vec2(cos(angle),sin(angle));
    float width, extent;
    if (dust) {
      shape = PUFF;
      width = (.016+.075*(1.-decay))*(.64+.56*s.x);
      extent = width+.021*rate;
      vec3 powder = vec3(.76,.74,.71);
      tint = vec4(powder*(.46+.65*r.z), .34*fade*fade);
    } else if (spark) {
      shape = SPARK;
      width = .0035*(.75+s.x);
      extent = width + rate*.009;
      vec3 hot = mix(vec3(1.,.16,.012),vec3(1.9,1.15,.42),fade*fade);
      tint = vec4(hot, min(1.,fade*3.));
    } else {
      float spin = (s.z-.5)*(.16+12.*t);
      axis = cos(spin)*axis + sin(spin)*vec2(-axis.y,axis.x);
      vec3 chip;
      if (glass) {
        // The shard flashes as its broad face turns through the light.
        shape = SHARD;
        float turn = abs(cos(6.283*s.z + (17.+21.*s.x)*t));
        width = (.003+.007*s.x)*(.22+.78*turn);
        extent = .006+.012*s.y+.001*rate;
        chip = mix(vec3(.08,.19,.23),vec3(1.25,1.4,1.5),turn*turn);
      } else if (wood) {
        shape = SPLINTER;
        // Thin curls flash a pale split face, then turn nearly edge-on.
        float roll = abs(cos(6.283*r.z+(12.+21.*s.x)*t));
        float pitch = abs(sin(6.283*s.z+(10.+14.*r.y)*t));
        width = (.0045+.009*s.x*s.x)*(.48+.52*roll);
        extent = (.012+.033*s.y)*(.36+.64*pitch)+.001*rate;
        chip = mix(vec3(.37,.15,.046),vec3(1.,.72,.35),roll)*(.57+.48*r.y);
      } else {
        shape = CHIP;
        width = stone ? (.0035+.0065*s.x*s.x)*ejection.y : .005*(.75+s.x);
        extent = width + rate*(stone ? .0015 : .0025);
        if (obsidian) chip = vec3(.045,.054,.074)+vec3(.42,.48,.57)*pow(s.z,3.);
        else if (rock) chip = vec3(.51,.58,.61)*(.73+.56*s.z);
        else if (stone) chip = vec3(.69,.65,.58)*(.73+.56*s.z);
        else chip = vec3(.34,.315,.29)*(.24+1.18*r.z);
      }
      tint = vec4(chip, min(1.,fade*3.));
      if (glass) tint.a *= .67;
    }
    eye.xy += (vec2(axis.y,-axis.x)*coord.x*width + axis*coord.y*extent)*min(1.,fade*4.);
    gl_Position = projectionMatrix * eye;
  }
`;

const fragmentShader = /* glsl */ `
  ${shapes}
  varying vec2 coord;
  varying vec4 tint;
  flat in int shape;
  varying vec3 cloud;
  uniform sampler2D dustNoise;
  uniform highp sampler2D wallDepth;
  uniform vec2 dustTexel;
  void main() {
    float d = dot(coord,coord);
    float coverage;
    vec3 color = tint.rgb;
    if (shape == CLOUD) {
      if (d>1. || cloud.z<=0.) discard;
      if (dustTexel.x > 0. && gl_FragCoord.z > texture2D(wallDepth,gl_FragCoord.xy*dustTexel).r) discard;
      float n = texture2D(dustNoise, (coord*3.+vec2(cloud.x,-cloud.y))*.1).r;
      coverage = 1.-smoothstep(.02,.91,d+.8*(.5-n));
      coverage *= smoothstep(0.,.08,cloud.z);
      color *= .6+.75*n+.13*coord.y;
    } else if (shape == PUFF) {
      coverage = 1.-smoothstep(0.,1.,d);
      coverage *= coverage;
    } else if (shape == SPARK) {
      coverage = 1.-smoothstep(.55,1.,d);
    } else if (shape == SHARD) {
      float edge = max(abs(coord.x-.17*coord.y)*1.55+.58*coord.y,abs(coord.y+.35*coord.x));
      coverage = 1.-smoothstep(.83,1.,edge);
      color += vec3(.45,.52,.56)*smoothstep(.48,.8,edge);
    } else if (shape == SPLINTER) {
      float ridge = coord.x+.16*coord.y;
      float edge = max(abs(ridge)/(.61-.32*coord.y),abs(coord.y-.35*coord.x));
      edge += .19*smoothstep(.48,.9,-coord.y)*(1.-smoothstep(.03,.17,abs(ridge+.23)));
      coverage = 1.-smoothstep(.78,1.,edge);
      color *= mix(.36,1.,smoothstep(-.12,.06,ridge))+.28*(1.-smoothstep(.01,.14,abs(ridge)));
    } else {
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

// Each instance is one impact. Draw the dust after all the chips, including
// fragments from later shots under automatic fire.
export class ImpactParticles extends Mesh<
  InstancedBufferGeometry,
  ShaderMaterial[]
> {
  private drawCount = 0;
  private readonly pointAge: InstancedBufferAttribute;
  private readonly normalSeed: InstancedBufferAttribute;
  private readonly reflectionMaterial: InstancedBufferAttribute;
  private readonly ejection: InstancedBufferAttribute;
  private readonly weights: InstancedBufferAttribute;
  private readonly billows: number[] = [];
  private reduced = false;
  constructor(capacity: number) {
    const geometry = new InstancedBufferGeometry();
    const vertices: number[] = [],
      indices: number[] = [];
    for (let i = 0; i < particles; i++) {
      const k = i * 4;
      vertices.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0);
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    geometry.setIndex(indices);
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.addGroup(0, chips * 6, 0);
    geometry.addGroup(chips * 6, (billows + plume) * 6, 0);
    super(geometry, [
      new ShaderMaterial({
        uniforms: {
          chipLimit: { value: chips },
          dustNoise: { value: dustNoise() },
          wallDepth: { value: null },
          dustTexel: { value: new Vector2() },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    ]);
    const attribute = (name: string) => {
      const data = new InstancedBufferAttribute(
        new Float32Array(capacity * 4),
        4,
      );
      geometry.setAttribute(name, data);
      return data;
    };
    this.pointAge = attribute("pointAge");
    this.normalSeed = attribute("normalSeed");
    this.reflectionMaterial = attribute("reflectionMaterial");
    this.ejection = attribute("ejection");
    this.weights = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute("billowWeight", this.weights);
    this.name = "range:particles";
    this.frustumCulled = false;
    geometry.instanceCount = 0;
  }

  prewarm(parent: Object3D) {
    // The shader uses world-space positions. An expired chip is clipped
    // regardless of the camera or the first frame's actual impacts.
    const geometry = this.geometry.clone();
    geometry.setDrawRange(0, 3);
    geometry.instanceCount = 1;
    geometry.attributes.pointAge.setW(0, debrisLifetime);
    const chip = new Mesh(geometry, this.material[0]);
    chip.frustumCulled = false;
    chip.onAfterRender = () => {
      chip.removeFromParent();
      geometry.dispose();
    };
    parent.add(chip);
  }

  begin() {
    this.drawCount = 0;
    this.billows.length = 0;
    this.geometry.instanceCount = 0;
  }

  emit(
    point: Vector3,
    age: number,
    spray: NonNullable<ReturnType<typeof impactSpray>>,
  ) {
    const { normal, reflected, material, seed } = spray;
    this.drawCount = Math.max(this.drawCount, spray.count);
    const i = this.geometry.instanceCount++;
    this.weights.setX(i, 1);
    if (spray.count === particles) this.billows.push(i);
    this.pointAge.setXYZW(i, point.x, point.y, point.z, age);
    this.normalSeed.setXYZW(i, normal.x, normal.y, normal.z, seed);
    this.ejection.setXYZW(
      i,
      spray.kick,
      spray.scale,
      spray.rebound,
      spray.spread,
    );
    this.reflectionMaterial.setXYZW(
      i,
      reflected.x,
      reflected.y,
      reflected.z,
      material,
    );
  }

  // Combine only the diffuse clouds left against the same patch of wall.
  // Keep every reflected jet, flying chip and newly struck cloud independent.
  private mergeBillows() {
    const p = this.pointAge,
      n = this.normalSeed;
    for (let a = 0; a < this.billows.length; a++) {
      const i = this.billows[a];
      if (p.getW(i) < 0.5 || this.weights.getX(i) < 1) continue;
      // At 30 impacts/s twelve neighbours cover the whole merge window.
      // Bound the search even when several players shoot at separate walls.
      const end = Math.min(this.billows.length, a + 13);
      for (let b = a + 1; b < end; b++) {
        const j = this.billows[b];
        if (
          this.weights.getX(j) < 1 ||
          p.getW(j) < 0.5 ||
          Math.abs(p.getW(j) - p.getW(i)) > 0.4 ||
          this.reflectionMaterial.getW(i) !== this.reflectionMaterial.getW(j) ||
          this.ejection.getX(i) !== this.ejection.getX(j)
        )
          continue;
        const x = p.getX(j) - p.getX(i),
          y = p.getY(j) - p.getY(i),
          z = p.getZ(j) - p.getZ(i);
        if (
          x * x + y * y + z * z > (0.32 * this.ejection.getX(i)) ** 2 ||
          Math.abs(x * n.getX(i) + y * n.getY(i) + z * n.getZ(i)) > 0.03 ||
          n.getX(i) * n.getX(j) +
            n.getY(i) * n.getY(j) +
            n.getZ(i) * n.getZ(j) <
            0.98
        )
          continue;
        // Transfer opacity over 150 ms so a new billow doesn't pop out
        // of existence at the instant it becomes eligible.
        const share = Math.min(
          1,
          (Math.min(p.getW(i), p.getW(j)) - 0.5) / 0.15,
        );
        this.weights.setX(i, this.weights.getX(i) + share);
        this.weights.setX(j, 1 - share);
        if (this.weights.getX(i) >= 4) break;
      }
    }
  }

  // Estimate projected area in units of the viewport. Hysteresis keeps
  // small camera movements from changing resolution every other frame.
  useHalfResolution(camera: Camera) {
    if (!this.visible || this.billows.length < 3) {
      this.reduced = false;
      return false;
    }
    camera.updateWorldMatrix(true, false);
    const projection = camera.projectionMatrix.elements;
    const sx = projection[0],
      sy = projection[5];
    let coverage = 0;
    for (const i of this.billows) {
      const { x, y, z } = eyePoint
        .fromBufferAttribute(this.pointAge, i)
        .applyMatrix4(camera.matrixWorldInverse);
      const scale = this.ejection.getX(i);
      const depth = -z;
      if (
        depth <= 0 ||
        (Math.abs(x) - scale) * sx > depth ||
        (Math.abs(y) - scale) * sy > depth
      )
        continue;
      coverage += sx * sy * (scale / Math.max(0.5, depth)) ** 2;
    }
    const threshold = gameConfig.effects === "high" ? 14 : 8;
    this.reduced = coverage > threshold * (this.reduced ? 0.7 : 1);
    return this.reduced;
  }

  finish() {
    this.visible = this.geometry.instanceCount > 0;
    if (this.visible) {
      if (
        this.billows.length >= 6 &&
        (gameConfig.effects === "low" || gameConfig.effects === "off")
      )
        this.mergeBillows();
      this.weights.needsUpdate = true;
      this.geometry.setDrawRange(0, this.drawCount * 6);
      this.material[0].uniforms.chipLimit.value =
        18 + cosmeticCount(chips - 18);
      this.pointAge.needsUpdate =
        this.ejection.needsUpdate =
        this.normalSeed.needsUpdate =
        this.reflectionMaterial.needsUpdate =
          true;
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material[0].uniforms.dustNoise.value.dispose();
    this.material[0].dispose();
  }
}
