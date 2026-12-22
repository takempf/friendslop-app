import { Vector4, type Camera, type Vector3 } from "three";

// Chord radius used by the sky shader. Project a direction, so moving the
// player only changes visibility, never the location of the sun on the lens.
export const sunRadius = 0.011;
export function projectSun(disc: Vector4, camera: Camera, sun?: Vector3) {
  if (!sun || sun.y <= 0) return disc.setScalar(0);
  disc.set(sun.x, sun.y, sun.z, 0).applyMatrix4(camera.matrixWorldInverse);
  disc.applyMatrix4(camera.projectionMatrix);
  if (disc.w <= 0) return disc.setScalar(0);
  const x = 0.5 + (0.5 * disc.x) / disc.w;
  const y = 0.5 + (0.5 * disc.y) / disc.w;
  if (x <= 0 || x >= 1 || y <= 0 || y >= 1) return disc.setScalar(0);
  const p = camera.projectionMatrix.elements;
  const r = (0.5 * sunRadius) / disc.w;
  return disc.set(x, y, r * p[0], r * p[5]);
}

// Only the solar disc writes inverse coverage into scene alpha. The depth
// test masks solid objects and normal blending accumulates cloud and glass
// opacity. Sample once per quad vertex, never per output pixel.
export const glareVertex = (source: "tDiffuse" | "image") => /* glsl */ `
  uniform sampler2D ${source};
  uniform vec4 sunDisc;
  varying vec2 vUv;
  varying vec3 vGlare;
  void main() {
    vUv = uv;
    vGlare = vec3(0.);
    if (sunDisc.z > 0.) {
      vec2 c = sunDisc.xy, r = sunDisc.zw;
      // Spread taps over a spiral so a moving edge covers them gradually.
      float blocked = 0.;
      vec2 axis = vec2(1.,0.);
      for (int i=0; i<16; i++) {
        vec2 offset = axis * sqrt((float(i)+.5)/16.) * .85;
        blocked += textureLod(${source}, c + offset*r, 0.).a;
        axis = mat2(-.73737,.67549,-.67549,-.73737) * axis;
      }
      vec2 edge = min(c,1.-c)/r;
      float coverage = max(0.,1.-blocked/16.);
      vGlare.z = smoothstep(0.,6.,min(edge.x,edge.y)) * smoothstep(.01,.09,coverage) * coverage;
      // Bound the spread when zooming without shrinking the sampled disc.
      vGlare.xy = (uv-c)/r * max(1.,r.y/.011);
    }
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

// Approximate the eye's point spread in solar radii, with a hot core,
// broader forward scatter and a faint warm veil over nearby silhouettes.
export const solarBloom = /* glsl */ `
  vec3 solarBloom(vec2 p) {
    float r2 = dot(p,p);
    if (r2 > 4900.) return vec3(0.);
    float r = sqrt(r2);
    float core = 46./(1.+.15*r2);
    float veil = 1.4/(1.+.003*r2);
    vec3 glow = vec3(1.,.94,.78)*core + vec3(1.,.66,.34)*veil;
    if (r < 36.) {
      // Uneven, feathered diffraction rays. Work in the image plane so
      // they stay fixed to the eye as the sun moves across the window.
      float angle = atan(p.y,p.x+.0001);
      angle += .05*sin(5.*angle+1.);
      vec3 rays = sin(angle*vec3(3.,7.,19.)+vec3(.52,.93,1.4));
      vec3 streaks = 1./(1.+rays*rays*vec3(96.,47.,16.));
      float flare = dot(streaks,vec3(.94,.49,.16));
      glow += vec3(1.,.89,.65)*flare*(1.-smoothstep(2.,36.,r));
    }
    return .60*glow*(1.-smoothstep(24.,70.,r));
  }
`;

export const glareFragment = /* glsl */ `
  varying vec3 vGlare;
  ${solarBloom}
  vec3 sunGlare() {
    if (vGlare.z < .001) return vec3(0.);
    return solarBloom(vGlare.xy) * vGlare.z;
  }
`;
