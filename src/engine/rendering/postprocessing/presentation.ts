import { glareFragment } from "./sunGlare";

// Reconstruction works in source texels. The mask and beam have a separate,
// fixed grid in output pixels, independent of the adaptive scene resolution.
export const presentation = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D image;
  uniform vec2 size;
  uniform int filterMode;
  uniform float sharpness, brightness, inverseGamma;
  uniform bool crt, slots;
  uniform float maskStrength, scanlines, pitch, glow, shift, vignette, pulse;
  ${glareFragment}

  // Separable Catmull-Rom. Combine the middle two weights in each dimension
  // using hardware bilinear sampling for nine fetches rather than sixteen.
  vec3 cubic(vec2 uv) {
    vec2 p=uv*size-.5;
    vec2 f=fract(p);
    vec2 w0=f*(-.5+f*(1.-.5*f));
    vec2 w1=1.+f*f*(-2.5+1.5*f);
    vec2 w2=f*(.5+f*(2.-1.5*f));
    vec2 w3=f*f*(-.5+.5*f);
    vec2 mid=w1+w2;
    vec2 base=floor(p)+.5;
    vec2 a=(base-1.)/size, b=(base+w2/mid)/size, c=(base+2.)/size;
    vec3 center=texture2D(image,b).rgb;
    vec3 value =
      w0.y*(w0.x*texture2D(image,a).rgb+mid.x*texture2D(image,vec2(b.x,a.y)).rgb+w3.x*texture2D(image,vec2(c.x,a.y)).rgb)+
      mid.y*(w0.x*texture2D(image,vec2(a.x,b.y)).rgb+mid.x*center+w3.x*texture2D(image,vec2(c.x,b.y)).rgb)+
      w3.y*(w0.x*texture2D(image,vec2(a.x,c.y)).rgb+mid.x*texture2D(image,vec2(b.x,c.y)).rgb+w3.x*texture2D(image,c).rgb);
    vec3 bound=.12*center+.008;
    return max(vec3(0.),clamp(value,center-bound,center+bound));
  }
  vec3 crossMean(vec2 uv,vec2 stepSize) {
    return .25*(texture2D(image,uv+vec2(stepSize.x,0.)).rgb+
      texture2D(image,uv-vec2(stepSize.x,0.)).rgb+
      texture2D(image,uv+vec2(0.,stepSize.y)).rgb+
      texture2D(image,uv-vec2(0.,stepSize.y)).rgb);
  }
  vec3 tube(vec3 light, vec2 uv, vec2 pixel) {
    if (shift>0.) {
      vec2 offset=vec2(shift*1.5*pixel.x,0.);
      light.rb += vec2(texture2D(image,uv+offset).r,texture2D(image,uv-offset).b)
                  - texture2D(image,uv).rb;
    }
    if (glow>0.) {
      vec3 halo=crossMean(uv,max(1.5/size,2.*pixel));
      light+=glow*.32*max(halo-.18,vec3(0.));
    }
    vec2 p=floor(gl_FragCoord.xy);
    float primary=mod(p.x,3.);
    vec3 phosphor=vec3(lessThan(abs(vec3(0.,1.,2.)-primary),vec3(.5)));
    // Unit average gain across each triad and each beam period.
    vec3 mask=1.+maskStrength*(phosphor-1./3.);
    if (slots) {
      float row=mod(p.y+mod(floor(p.x/3.),2.)*pitch,2.*pitch);
      mask*=1.+maskStrength*.42*(1./(2.*pitch)-float(row<1.));
    }
    float beam=1.-scanlines*.65*cos(6.2831853*p.y/pitch);
    vec2 edge=uv*2.-1.;
    float falloff=1.-vignette*smoothstep(.35,2.,dot(edge,edge));
    return max(vec3(0.),light)*mask*beam*falloff*pulse;
  }
  void main() {
    vec2 pixel=fwidth(vUv);
    vec2 uv=filterMode==0?(floor(vUv*size)+.5)/size:vUv;
    vec3 light=filterMode==2?cubic(uv):texture2D(image,uv).rgb;
    if(sharpness>0.) {
      vec3 mean=crossMean(uv,1./size);
      vec3 detail=light-mean;
      vec3 limit=.22*light+.005;
      light+=sharpness*clamp(detail,-limit,limit);
    }
    light+=sunGlare();
    if(crt) light=tube(light,uv,pixel);
    gl_FragColor=vec4(max(light*brightness,vec3(0.)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    if(inverseGamma!=1.) gl_FragColor.rgb=pow(max(gl_FragColor.rgb,vec3(0.)),vec3(inverseGamma));
  }
`;
