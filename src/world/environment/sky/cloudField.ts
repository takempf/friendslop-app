import {
  Data3DTexture,
  LinearFilter,
  RGFormat,
  RepeatWrapping,
  MathUtils,
} from "three";
import { sheetLightning } from "./skyShader";
import { glazing } from "@/world/summit/architecture/visibility";
import { randomStream } from "@/world/summit/architecture/geometry";

// The red channel carries five octaves of periodic noise from the
// cerrito-3d approach. Green stores an inverted Worley distance field.
// Both filter together in a single 512 KiB volume.
export function cloudNoise() {
  const random = randomStream(456),
    size = 64;
  const field = new Float32Array(size ** 3);
  const { lerp, smoothstep } = MathUtils;
  for (let f = 4; f <= size; f *= 2) {
    const lattice = Float32Array.from({ length: f ** 3 }, random);
    const weight = (4 / f) ** 0.82;
    const at = (x: number, y: number, z: number) =>
      lattice[(x % f) + f * ((y % f) + f * (z % f))];
    const base = Array.from({ length: size }, (_, i) =>
      Math.floor((i * f) / size),
    );
    const mix = base.map((v, i) => smoothstep((i * f) / size - v, 0, 1));
    for (let z = 0; z < size; z++)
      for (let y = 0; y < size; y++) {
        const k = base[z],
          j = base[y];
        const row = (i: number) =>
          lerp(
            lerp(at(i, j, k), at(i, j + 1, k), mix[y]),
            lerp(at(i, j, k + 1), at(i, j + 1, k + 1), mix[y]),
            mix[z],
          );
        let a = row(0),
          b = row(1);
        for (let x = 0; x < size; x++) {
          if (x && base[x] !== base[x - 1]) {
            a = b;
            b = row(base[x] + 1);
          }
          field[x + size * (y + size * z)] +=
            weight * (lerp(a, b, mix[x]) - 0.5);
        }
      }
  }
  // Splat the squared distance around each centre once, wrapping at
  // the volume boundary. This avoids searching 27 cells per sample.
  const spacing = 8,
    mask = size - 1;
  const nearest = new Float32Array(field.length).fill(spacing * spacing);
  for (let z = 0; z < size; z += spacing)
    for (let y = 0; y < size; y += spacing)
      for (let x = 0; x < size; x += spacing) {
        const cx = x + random() * spacing,
          cy = y + random() * spacing,
          cz = z + random() * spacing;
        for (let k = Math.ceil(cz - spacing); k < cz + spacing; k++) {
          const zz = (k - cz) ** 2;
          for (let j = Math.ceil(cy - spacing); j < cy + spacing; j++) {
            const yz = zz + (j - cy) ** 2;
            if (yz >= spacing * spacing) continue;
            const row = ((k & mask) * size + (j & mask)) * size;
            for (let i = Math.ceil(cx - spacing); i < cx + spacing; i++) {
              const index = row + (i & mask);
              nearest[index] = Math.min(nearest[index], yz + (i - cx) ** 2);
            }
          }
        }
      }
  const bytes = new Uint8Array(field.length * 2);
  for (let i = 0; i < field.length; i++) {
    bytes[i * 2] = MathUtils.clamp(128 + 190 * field[i], 0, 255);
    bytes[i * 2 + 1] = 255 * (1 - Math.sqrt(nearest[i]) / spacing);
  }
  const texture = new Data3DTexture(bytes, size, size, size);
  texture.format = RGFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// One self-shadowed cumulus deck and two much cheaper high layers.
// Each drift traverses a whole number of tiles during the shared cycle.
export const marchFrag = /* glsl */ `
  uniform highp sampler3D volume;
  uniform mat4 uInvProjection, uCameraWorld;
  uniform vec3 sun, moon, cloudLight, cloudAmbient;
  uniform vec2 skyTime;
  uniform vec4 deck, weatherSky;
  ${sheetLightning}
  varying vec2 vUv;

  const int paneCount = ${glazing.length};
  uniform vec3 paneMin[paneCount], paneMax[paneCount];

  // The low-res pass has no scene depth. Only march rays that could leave
  // the building. Expand each pane by two cloud texels at its farthest
  // corner to include both bilinear reconstruction and the cross filter.
  bool throughGlass(vec3 eye,vec3 ray) {
    vec3 footprint = 2.1 * fwidth(ray);
    vec3 inv = 1. / mix(ray,vec3(1.e-7),lessThan(abs(ray),vec3(1.e-7)));
    for(int i=0;i<paneCount;i++) {
      vec3 lo=paneMin[i]-eye, hi=paneMax[i]-eye;
      vec3 pad=footprint*length(max(abs(lo),abs(hi)));
      vec3 a=(lo-pad)*inv, b=(hi+pad)*inv;
      vec3 nearT=min(a,b), farT=max(a,b);
      float first=max(0.,max(nearT.x,max(nearT.y,nearT.z)));
      if(first<=min(farT.x,min(farT.y,farT.z)))return true;
    }
    return false;
  }

  vec2 field(vec3 p){ return textureLod(volume,p,0.).rg; }

  const float depth=1080.;
  const vec3 scale=vec3(1./4320.,1./3640.,1./4320.);
  const float vSpan=depth*scale.y;

  // Large, slowly evolving weather systems carry both shallow broken
  // cumulus and taller towers. Wind shear tilts the tops downwind.
  float shape(vec3 p){
    float h=p.y/vSpan;
    float weather=field(vec3(.25*p.xz,.71+skyTime.y)).r;
    vec2 billow=field(p);
    float lift=smoothstep(.24,.79,weather);
    float tall=.39+.77*lift;
    float ceiling=smoothstep(.24*tall,1.1*tall,h);
    float foot=1.-smoothstep(-.03,.16,h);
    return .74*billow.r+.26*billow.g+.21*(weather-.5)-.495+.56*(deck.x-.4)-.37*ceiling-.26*foot;
  }

  float density(vec3 p,float distanceToEye) {
    float d=shape(p);
    if(d<-.14) return 0.;
    // Rounded clusters give way to smaller, torn edges as the cloud
    // mixes with dry air. Reduce frequencies below the pixel footprint.
    float fine=1.-smoothstep(5600.,16400.,distanceToEye);
    vec3 q=p*3.+vec3(0.,-skyTime.y*5.,0.);
    float gain=.39*fine;
    for(int i=1;i<FBM_OCTAVES;i++){
      if(gain<.006) break;
      vec2 detail=field(q);
      float rim=mix(detail.g,1.-detail.g,smoothstep(.0,.24,d));
      d+=gain*(.54*rim+.46*detail.r-.51);
      q=q.zxy*2.+(detail.r-.5)*.43;
      gain*=.53;
    }
    float h=p.y/vSpan;
    return max(d,0.)*smoothstep(0.,.065,h)*(1.-smoothstep(.70,1.,h));
  }

  // Short, dense steps around the sample preserve small shadows. The
  // rest trace deeper into the cloud to pick up neighbouring towers.
  float opticalDepth(vec3 p,vec3 key) {
    float optical=0., last=0.;
    for(int i=0;i<LIGHT_STEPS;i++){
      float t=(float(i)+1.)/float(LIGHT_STEPS);
      float reach=.3*t*t;
      vec3 q=p+key*(last+reach)*.5;
      if(q.y>vSpan || optical>.14)break;
      optical+=max(0.,shape(q))*(reach-last);
      last=reach;
    }
    return optical*172.;
  }

  // Intersect a curved shell to avoid singularities at grazing angles.
  vec2 highUV(vec3 eye,vec3 dir,float altitude) {
    float h=altitude-eye.y;
    float t=2.*h/(dir.y+sqrt(dir.y*dir.y+2.*h/6371000.));
    return eye.xz+dir.xz*t;
  }
  vec2 upperDeck(vec3 eye,vec3 dir){
    vec3 mid=vec3(highUV(eye,dir,2900.)/vec2(15900.,21600.)-deck.w*vec2(9.,3.)/16.,.31);
    vec2 drift=field(mid)-.5;
    float cover=field(vec3(mid.xy,.87)).r;
    vec2 cells=field(mid*5.+drift.x*.27);
    float detail=smoothstep(.08,.34,dir.y);
    float tendril=mix(.5,field(mid.yzx*16.+cells.r*.24).r,detail);
    float tufts=smoothstep(.53,.76,cover*.42+cells.g*.15+cells.r*.24+tendril*.19)*.53;
    vec3 ice=vec3(highUV(eye,dir,7100.)/vec2(33100.,38900.)-deck.w*vec2(8.,3.)/16.,.14);
    float curl=field(ice).r;
    ice.z+=curl*.19;
    vec3 fibres=vec3(ice.x,ice.y*4.+curl*.47,ice.z);
    float cirrus=.55*field(ice).r+.29*field(fibres*4.).r+.16*mix(.5,field(fibres*12.).r,detail);
    return vec2(tufts,.37*smoothstep(.43,.8,cirrus))*smoothstep(.025,.16,dir.y);
  }

  void main(){
    vec3 ray=mat3(uCameraWorld)*(uInvProjection*vec4(vUv*2.-1.,1.,1.)).xyz;
    vec3 eye=uCameraWorld[3].xyz;
    vec3 dir=normalize(ray);
    gl_FragColor=vec4(0.);
    if(!throughGlass(eye,ray)||dir.y<=.02)return;
    float day=smoothstep(-.18,.18,sun.y);
    float solar=max(0.,dot(dir,sun));
    float gold=(1.-smoothstep(.015,.22,abs(sun.y+.03)))*(1.-weatherSky.x);
    float silver=pow(max(0.,dot(dir,moon)),32.)*(1.-day)*(.5-.5*dot(moon,sun));
    vec3 glow=vec3(1.,.27,.075)*gold*(.11+.74*solar*solar);
    vec3 fill=cloudAmbient+vec3(.003,.006,.014)+.11*day+glow*.17;
    vec3 beam=cloudLight+glow+vec3(.09,.13,.23)*silver;
    fill*=1.-.45*weatherSky.y;
    beam*=1.-.62*weatherSky.x;
    float base=deck.y;
    vec3 emitter=mix(moon,sun,smoothstep(-.21,-.095,sun.y));
    emitter.y=max(.045,emitter.y);
    vec3 key=normalize(emitter*scale);
    float forward=.39+.16*solar+.36*pow(solar,6.)+2.4*pow(solar,42.);
    float entry=(base-eye.y)/dir.y;
    float exitDistance=min((base+depth-eye.y)/dir.y,19200.);
    float stride=max(0.,exitDistance-entry)/float(MAX_STEPS);
    float jitter=.17+.66*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float transmission=1.;
    vec3 scattered=vec3(0.);
    for(int i=0;i<MAX_STEPS;i++){
      float t=entry+(float(i)+jitter)*stride;
      if(t>=exitDistance||transmission<.01||deck.x<=.01)break;
      vec3 p=(eye+t*dir-vec3(0.,base,0.))*scale;
      p.xz+=vec2(.08,-.28)-deck.w*vec2(1.,.25)-p.y*vec2(.21,.075);
      float d=density(p,t)*(1.-smoothstep(11800.,19200.,t));
      if(d<=0.) continue;
      float a=1.-exp(-d*.039*stride*deck.z*smoothstep(.01,.25,deck.x));
      float tau=opticalDepth(p,key);
      // Direct transmission gives a bright rim. A broader, attenuated
      // lobe approximates light scattered back into the shaded interior.
      float direct=exp(-tau);
      float bounce=.24*exp(-.25*tau);
      float height=p.y/vSpan;
      float powder=1.-exp(-d*20.);
      vec3 radiance=fill*(.43+.63*height+.32*direct)
         +beam*(direct*forward+bounce*(.32+.62*powder));
      radiance=mix(radiance,fill*1.33,smoothstep(3800.,16800.,t)*.71);
      scattered+=a*transmission*radiance;
      transmission*=1.-a;
    }
    vec2 high=upperDeck(eye,dir)*mix(vec2(.02,.32),vec2(1.),smoothstep(.0,.42,deck.x));
    float thin=1.-(1.-high.x)*(1.-high.y);
    vec3 haze=fill*1.35+beam*(.5+.45*high.y)+.25*day;
    // Compress highlights in straight colour so even the thin cloud edges
    // retain detail when composited into the 8-bit scene.
    float opacity=1.-transmission+thin*transmission;
    vec3 radiance=(scattered+haze*thin*transmission)/max(opacity,.0001);
    vec3 peak=max(radiance-.61,0.);
    radiance=min(radiance,vec3(.61))+.42*peak/(.42+peak);
    radiance+=sheetLight(dir,weatherSky);
    // At grazing angles the distant cloud base is seen through kilometres
    // of the same moist air that obscures the rim.
    opacity*=mix(1.,smoothstep(.045,.44,dir.y),.92*weatherSky.x);
    gl_FragColor=vec4(radiance*opacity,opacity);
  }
`;
