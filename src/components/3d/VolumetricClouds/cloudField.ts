import {
  Data3DTexture,
  LinearFilter,
  RedFormat,
  RepeatWrapping,
  MathUtils,
} from "three";
import { randomStream } from "@/level/geometry";

// Periodic noise volume adapted from cerrito-3d. Bake five frequencies
// into one 256 KiB texture so the hardware interpolates all three axes.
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
  const bytes = Uint8Array.from(field, (v) =>
    MathUtils.clamp(128 + 190 * v, 0, 255),
  );
  const texture = new Data3DTexture(bytes, size, size, size);
  texture.format = RedFormat;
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
  varying vec2 vUv;

  float field(vec3 p){return textureLod(volume,p,0.).r;}
  const vec3 scale=vec3(1./2700.,1./1440.,1./2700.);
  float shape(vec3 p){
    float h=p.y*4.;
    float profile=max((.30-h)*.58,(h-.30)*.32);
    return field(p)*.78+field(p*vec3(2.,1.8,2.)+.35)*.22-.53-profile;
  }
  float envelope(float h){
    return smoothstep(0.,.14,h)*(1.-smoothstep(.72,1.,h));
  }
  float lightMarch(vec3 p,vec3 key){
    float optical=0.;
    for(int i=0;i<LIGHT_STEPS;i++){
      float t=(float(i)+.5)/float(LIGHT_STEPS);
      vec3 q=p+key*(.019+.23*t*t);
      optical+=max(0.,shape(q))*envelope(q.y*4.);
    }
    return exp(-16.*optical/float(LIGHT_STEPS));
  }
  float billows(vec3 p,float range){
    float d=shape(p);
    if(d<-.17)return 0.;
    float edge=0., gain=.25;
    vec3 q=p*4.+vec3(0.,-skyTime.y*4.,0.);
    for(int i=1;i<FBM_OCTAVES;i++){
      edge+=(field(q+edge*.17)-.5)*gain;
      q*=2.;
      gain*=.52;
    }
    return max(0.,d+edge*(1.-smoothstep(2600.,6800.,range)))*envelope(p.y*4.);
  }
  // Intersect a curved shell to avoid singularities at grazing angles.
  vec2 highUV(vec3 eye,vec3 dir,float altitude) {
    float h=altitude-eye.y;
    float t=2.*h/(dir.y+sqrt(dir.y*dir.y+2.*h/6371000.));
    return eye.xz+dir.xz*t;
  }
  vec2 upperDeck(vec3 eye,vec3 dir){
    vec3 middle=vec3(highUV(eye,dir,2100.)/vec2(10300.,14200.)-skyTime.y*vec2(11.,3.),.41);
    float d=.67*field(middle)+.23*field(middle*3.)+.1*field(middle*9.);
    float tufts=smoothstep(.60,.77,d)*.7;
    vec3 ice=vec3(highUV(eye,dir,6100.)/vec2(23000.,35000.)-skyTime.y*vec2(9.,4.),.25);
    float curl=field(ice);
    ice.z+=curl*.21;
    vec3 fibres=vec3(ice.x,ice.y*3.+curl*.36,ice.z);
    float cirrus=.6*field(ice)+.28*field(fibres*4.)+.12*field(fibres*11.);
    return vec2(tufts,.28*smoothstep(.48,.83,cirrus))*smoothstep(.025,.11,dir.y);
  }
  void main(){
    vec3 dir=normalize(mat3(uCameraWorld)*(uInvProjection*vec4(vUv*2.-1.,1.,1.)).xyz);
    gl_FragColor=vec4(0.);
    if(dir.y<=.02)return;
    vec3 eye=uCameraWorld[3].xyz;
    float day=smoothstep(-.18,.18,sun.y);
    float solar=max(0.,dot(dir,sun));
    float gold=1.-smoothstep(.015,.22,abs(sun.y+.03));
    float silver=pow(max(0.,dot(dir,moon)),32.)*(1.-day)*(.5-.5*dot(moon,sun));
    vec3 glow=vec3(1.,.27,.075)*gold*(.11+.74*solar*solar);
    vec3 fill=cloudAmbient+vec3(.003,.006,.018)+.12*day+glow*.14;
    vec3 beam=cloudLight*(.59+.65*solar)+glow+vec3(.09,.13,.23)*silver;
    vec3 emitter=mix(moon, sun, smoothstep(-.21,-.095,sun.y));
    emitter.y=max(.04,emitter.y);
    vec3 key=normalize(emitter*scale);

    float entry=(240.-eye.y)/dir.y;
    float exitDistance=min((600.-eye.y)/dir.y,8200.);
    float stride=max(0.,exitDistance-entry)/float(MAX_STEPS);
    float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float transmission=1., shade=0.;
    for(int i=0;i<MAX_STEPS;i++){
      float t=entry+(float(i)+jitter)*stride;
      if(t>=exitDistance||transmission<.008)break;
      vec3 p=(eye+t*dir-vec3(0.,240.,0.))*scale;
      p.xz+=vec2(.32,-1.17)-skyTime.y*vec2(23.,8.);
      float d=billows(p,t)*(1.-smoothstep(5700.,8200.,t));
      if(d<=0.)continue;
      float a=1.-exp(-d*.067*stride);
      float light=.067+.29*p.y*4.+.68*lightMarch(p,key);
      shade+=a*transmission*light;
      transmission*=1.-a;
    }
    float alpha=1.-transmission;
    float lit=smoothstep(.08,1.,shade/max(.001,alpha));
    float rim=smoothstep(.32,1.,lit);
    vec3 bank=fill*(.62+.7*lit)+beam*(rim*rim+.12*lit+1.8*pow(solar,64.)*transmission*rim);
    vec2 high=upperDeck(eye,dir);
    float thin=1.-(1.-high.x)*(1.-high.y);
    vec3 haze=fill*1.35+beam*(.5+.45*high.y)+.25*day;
    // Compress highlights in straight colour so even the thin cloud edges
    // retain detail when composited into the 8-bit scene.
    float opacity=alpha+thin*transmission;
    vec3 radiance=(bank*alpha+haze*thin*transmission)/max(opacity,.0001);
    vec3 peak=max(radiance-.61,0.);
    radiance=min(radiance,vec3(.61))+.42*peak/(.42+peak);
    gl_FragColor=vec4(radiance*opacity,opacity);
  }
`;
