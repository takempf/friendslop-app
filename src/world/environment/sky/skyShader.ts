import {
  solarBloom,
  sunRadius,
} from "@/engine/rendering/postprocessing/sunGlare";

// Camera-centred box at far depth. Opaque terrain rejects sky fragments early.
export const skyVertex = /* glsl */ `
  varying vec3 vRay;
  void main() {
    vRay = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position = clip.xyww;
  }
`;

export const sheetLightning = /* glsl */ `
  vec3 sheetLight(vec3 dir, vec4 weather) {
    // A distant patch of lit cloud. No exposure change or light on the court.
    vec2 delta=dir.xy-vec2(weather.w,.27);
    float falloff=max(0.,1.-5.*dot(delta,delta))*smoothstep(.0,.25,dir.y);
    return vec3(.13,.17,.25)*weather.z*falloff*falloff;
  }
`;

// Adapted from the cerrito-3d dome and sky. Evaluate scattering only on
// visible rays, in linear light, before Three applies the scene colour space.
export const skyFragment = /* glsl */ `
  uniform vec3 sun, moon, horizon, sunlight;
  uniform sampler2D moonSurface;
  uniform bool sunMask;
  uniform vec4 weatherSky;
  uniform mat4 projectionMatrix;
  varying vec3 vRay;
  ${solarBloom}
  ${sheetLightning}

  vec3 atmosphere(vec3 dir,float day) {
    float y=max(dir.y,0.);
    float mu=dot(dir,sun), forward=max(mu,0.);
    float path=inversesqrt(y*y+.00085);
    vec3 ray=vec3(.86,1.38,1.94)*(1.-exp(-path*vec3(.032,.095,.235)));
    ray*=vec3(day,day,smoothstep(-.195,.16,sun.y))*(.82+.32*mu*mu);
    float low=exp(-14.*y);
    float gold=smoothstep(-.14,.005,sun.y)*(1.-smoothstep(.005,.32,sun.y));
    float dusk=smoothstep(-.2,-.055,sun.y)*(1.-smoothstep(-.055,.055,sun.y));
    float tint=gold*exp(-y*5.4)*(.17+.83*forward*forward*forward);
    ray*=1.-vec3(0.,.65,.92)*tint;
    // Amber near the sun, a pink belt above the Earth's shadow opposite it.
    float belt=(y-.048+sun.y*.54+mu*.034)/.043;
    float rose=(gold*.26+dusk*.15)*exp(-belt*belt)*(1.-.72*forward);
    float shadow=1.-smoothstep(-.03,.045,y+.94*sun.y);
    ray*=1.-dusk*shadow*(1.-forward)*.72;
    ray+=vec3(.7,.25,.23)*rose+vec3(.018,.045,.18)*dusk*shadow;
    ray+=vec3(1.,.32,.09)*(.12+2.6*forward*forward)*(gold+dusk*.72)*low;
    ray+=sunlight*(day*.008)/pow(1.095-mu,1.3);
    ray+=vec3(.87,.78,.58)*day*exp(-y*21.)*(.76+.46*forward);
    float night=1.-smoothstep(-.2,-.01,sun.y);
    float lunar=.5-.5*dot(sun,moon);
    ray+=night*(vec3(.002,.005,.022)+vec3(.012,.025,.075)*lunar/
      (1.+32.*(1.-dot(dir,moon))));
    // The game renders linear colours into an 8-bit target. Roll off the
    // scattering peak near the horizon before adding the solar disc.
    vec3 excess=max(ray-.54,0.);
    ray=min(ray,vec3(.54))+.46*excess/(.46+excess);
    return mix(horizon,ray,smoothstep(0.,.125,y));
  }

  vec3 lunarDisc(vec3 dir,float day){
    // Tangent coordinates avoid seams and keep the disc round near the horizon.
    vec3 right=normalize(vec3(-moon.z,0.,moon.x));
    vec3 up=cross(right,moon);
    vec2 m=vec2(dot(dir,right),dot(dir,up))/.018;
    vec2 dx=dFdx(m), dy=dFdy(m);
    float edge=max(.001,.6*max(length(dx),length(dy)));
    float r=length(m);
    if(dot(dir,moon)<.96 || moon.y<-.02) return vec3(0.);
    vec3 key=vec3(dot(sun,right),dot(sun,up),-dot(sun,moon));
    float fraction=clamp(.5+.5*key.z,0.,1.);
    float d=length(m-key.xy*(1.-fraction));
    vec3 glow=vec3(.62,.78,1.)*(.16*exp(-1.6*d)+.029*exp(-.46*d))*sqrt(fraction);
    if(r>1.+edge)return glow*(1.-day);
    // Red stores albedo. Green and blue encode the east and north slopes.
    vec3 map=textureGrad(moonSurface,.5+.5*m,.5*dx,.5*dy).rgb;
    vec3 sphere=normalize(vec3(m,sqrt(max(0.,1.-r*r))));
    vec3 east=normalize(vec3(max(.001,sphere.z),0.,-sphere.x));
    vec2 slope=(map.gb*255.-128.)/512.;
    vec3 n=normalize(sphere+2.6*(slope.x*east+slope.y*cross(sphere,east)));
    float incidence=max(dot(n,key),0.);
    float diffuse=incidence/(incidence+max(.04,n.z));
    float lit=smoothstep(-.09,.04,dot(sphere,key))*sqrt(min(1.,1.68*diffuse+.16*incidence));
    float albedo=clamp(1.72*map.r-.38,.27,1.);
    vec3 disc=vec3(1.,.97,.91)*lit*albedo*albedo*1.85+vec3(.009,.012,.019)*(1.-fraction);
    return (glow+disc*(1.-smoothstep(1.-edge,1.+edge,r)))*mix(1.,.12,day);
  }

  vec4 clearSky(vec3 dir) {
    float day=smoothstep(-.14,.14,sun.y);
    vec3 light=atmosphere(dir,day);
    float r=length(dir-sun)/${sunRadius};
    float edge=max(.001,.5*fwidth(r));
    float limb=.52+.48*sqrt(max(0.,1.-r*r));
    float disc=1.-smoothstep(1.-edge,1.+edge,r);
    float halo=exp(-.105*r)*(1.-smoothstep(28.,45.,r));
    float rise=smoothstep(0.,.08,sun.y);
    light+=sunlight*smoothstep(-.018,.014,sun.y)*(3.5/(1.+r*r)+.86*halo+14.*disc*limb);
    // Direct-to-canvas settings have no scene texture. Keep the same glare
    // on visible sky fragments and leave canvas alpha fully opaque.
    if (!sunMask && rise>0. && r<70.) {
      vec2 p=(mat3(viewMatrix)*(dir-sun)).xy;
      p*=r/max(.00001,length(p)) * max(1.,projectionMatrix[1][1]*.5);
      light+=solarBloom(p)*smoothstep(.055,.14,sun.y);
    }
    light+=lunarDisc(dir,day)*smoothstep(0.,.024,dir.y);
    return vec4(light,sunMask ? 1.-disc*rise : 1.);
  }

  void main(){
    vec3 dir=normalize(vRay);
    // A closed deck completely masks scattering, both discs and solar glare.
    // Weather is uniform across the draw, so derivatives stay well defined.
    vec3 deck=horizon*mix(1.,.42,smoothstep(.0,.75,dir.y));
    gl_FragColor=vec4(deck,1.);
    if(weatherSky.x<1.) gl_FragColor=mix(gl_FragColor,clearSky(dir),1.-weatherSky.x);
    gl_FragColor.rgb+=sheetLight(dir,weatherSky);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    gl_FragColor.rgb+=(noise-.5)/255.;
  }
`;
