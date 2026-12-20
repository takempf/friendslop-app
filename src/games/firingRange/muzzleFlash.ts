import {
  AdditiveBlending,
  Mesh,
  type MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boreY } from "./gunModels";
import { WEAPONS, type WeaponId } from "./weapons";

// One draw for the end-on burst and the plume running down the bore.
// Project the bore into the eye plane so the side view never goes edge-on.
const vertexShader = /* glsl */ `
  uniform float size;
  uniform float phase;
  uniform float seed;
  varying vec2 p;
  varying float side;
  void main() {
    vec3 eye = modelViewMatrix[3].xyz;
    vec3 forward = -modelViewMatrix[2].xyz;
    vec2 axis = forward.xy * (-eye.z) + eye.xy * forward.z;
    float oblique = length(axis) / max(length(eye), .001);
    axis /= max(.0001, length(axis));
    float radius = size * (.9 + .22 * seed) * (1. + .25 * phase);
    p = position.xy;
    if (position.z > .5) {
      side = smoothstep(.035, .45, oblique);
      p.y = uv.y;
      eye += forward * (uv.y * radius * 2.6);
      eye.xy += vec2(axis.y, -axis.x) * p.x * radius * .65;
    } else {
      side = -1.;
      eye += forward * radius * .39;
      eye.xy += p * radius;
      float a = seed * 6.283;
      p = mat2(cos(a),sin(a),-sin(a),cos(a)) * p;
    }
    gl_Position = projectionMatrix * vec4(eye,1.);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float phase;
  uniform float seed;
  varying vec2 p;
  varying float side;

  float hash(vec2 q) {
    vec3 k = fract(q.xyx * vec3(.1031, .103, .0973));
    k += dot(k, k.yzx + 33.33);
    return fract((k.x + k.y) * k.z);
  }
  float noise(vec2 q) {
    vec2 i = floor(q), f = fract(q);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
               mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
  }

  void main() {
    float n = noise(p*8. + seed*71. - phase*2.);
    float heat, glow;
    if (side < 0.) {
      float r = length(p);
      float a = atan(p.y, p.x + .00001);
      float lobes = pow(.5 + .5*cos(5.*a + n*1.4), 4.);
      float edge = .29 + .48*lobes + .32*(n-.5);
      heat = 1. - smoothstep(.04, max(.08,edge-.19*phase), r);
      glow = pow(max(0.,1.-r), 3.) * .78;
    } else {
      float t = p.y;
      float edge = .14 + .62*sin(3.14159*pow(t,.67));
      float d = abs(p.x + (n-.5)*.28*t);
      heat = (1.-smoothstep(.0, edge*(.55+n*.65), d)) *
             (1.-smoothstep(.08,1.,t + phase*.38 + (n-.5)*.28));
      float base = side * smoothstep(0.,.075,t);
      heat *= base;
      glow = .34 * (1.-smoothstep(0.,1.,d)) * (1.-t) * base;
    }
    float fade = 1. - smoothstep(.12, 1., phase);
    vec3 flame = mix(vec3(1.,.23,.025),vec3(1.,.96,.77),smoothstep(.2,.85,heat));
    gl_FragColor = vec4(flame * (1.65*heat + glow), fade);
  }
`;

const end = new PlaneGeometry(2, 2);
const cards = mergeGeometries([end, end.clone().translate(0, 0, 1)]);
const sizes = { falcon9: 0.068, dragon: 0.125, cmp150: 0.086 };

export function muzzleFlash(weapon: WeaponId) {
  const phase = { value: 0 },
    seed = { value: 0 },
    spill = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { phase, seed, size: { value: sizes[weapon] } },
    vertexShader,
    fragmentShader,
    transparent: true,
    toneMapped: false,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const mesh = new Mesh(cards, material);
  mesh.name = "Muzzle flash";
  mesh.position.set(0, boreY, WEAPONS[weapon].muzzleZ);
  mesh.visible = false;
  let lastShot = -Infinity;
  // Bounce warm light onto the front of the weapon without adding a
  // point light to every material in the entire facility.
  const illuminate: MeshStandardMaterial["onBeforeCompile"] = (shader) => {
    shader.uniforms.spill = spill;
    shader.uniforms.muzzle = { value: mesh.position };
    shader.vertexShader =
      "uniform vec3 muzzle; varying float muzzleLight;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      vec3 toFlash = muzzle - position - vec3(0., 0., .035);
      muzzleLight = (.18 + max(0., dot(normal, normalize(toFlash)))) /
                    (1. + 160. * dot(toFlash,toFlash));`,
      );
    shader.fragmentShader =
      "uniform float spill; varying float muzzleLight;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1., .36, .065) * muzzleLight * spill;`,
      );
  };
  return {
    mesh,
    illuminate,
    update(shot: number, age: number) {
      // A late frame or remote packet can miss the peak. Present it once,
      // but never replay a stale shot on pickup or reconnect.
      const first = shot !== lastShot && age >= 0 && age < 0.12;
      if (first) {
        lastShot = shot;
        seed.value = (shot * 1000 * 0.618033989) % 1;
      }
      mesh.visible = first || (age >= 0 && age < 0.044);
      phase.value = !mesh.visible ? 1 : first ? 0 : age / 0.044;
      spill.value = (1 - phase.value) ** 2;
    },
  };
}
