import {
  DataTexture,
  InstancedMesh,
  InstancedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  PlaneGeometry,
  type Texture,
} from "three";
import { grainField } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";
import { obsidianBreak } from "./obsidianBreak";

export const breakSpan = 0.31;
const depth = 0.034;
export const breakDepth = 0.023;

const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Bake a rough, sheared surface once. The fracture boundary, coarse aggregate
// and pores have different spatial scales, all in the same height field.
const size = 256;
const width = 4 * size;
function concreteBreak(random: () => number) {
  const boundary = grainField(
    size,
    [
      [4, 0.48],
      [9, 0.34],
      [18, 0.18],
      [42, 0.11],
      [105, 0.047],
    ],
    random,
  );
  const aggregate = grainField(
    size,
    [
      [8, 0.22],
      [18, 0.13],
      [48, 0.079],
      [120, 0.065],
    ],
    random,
  );
  const height = new Float32Array(size * size);
  for (let i = 0; i < height.length; i++) {
    const x = 2 * (((i % size) + 0.5) / size) - 1;
    const y = 2 * ((Math.floor(i / size) + 0.5) / size) - 1;
    const r = Math.hypot(x, 0.92 * y);
    const edge =
      0.58 - r + boundary[i] * clamp(3 * r) + 0.05 * (random() - 0.5);
    // Leave at least seven texels for the widest cavity sample.
    const margin = 0.94 - Math.hypot(x, y);
    if (edge <= 0 || margin <= 0) continue;
    // Shallow flaking at the lip, a rough ledge where a larger piece
    // split away, and small pits in the exposed cement.
    const shelf =
      0.08 +
      0.24 * clamp(edge * 5) +
      0.22 * clamp((edge + 0.14 * x - 0.12) * 12);
    const pore = random() ** 20;
    const grain = aggregate[i] + 0.05 * (random() - 0.5) + 0.115 * pore;
    height[i] =
      clamp(shelf + 0.18 * clamp(1 - r * 2.6) + grain) *
      clamp(edge * 25) *
      clamp(margin * 16);
  }

  return height;
}

function carve(data: Uint8Array, variant: number, obsidian: boolean) {
  const random = randomStream(8371 + variant * 3671);
  const height = obsidian
    ? obsidianBreak(size, variant)
    : concreteBreak(random);
  const column = (variant % 2) + (obsidian ? 2 : 0);
  const offset = column * size + Math.floor(variant / 2) * size * width;
  const slope = (depth * size) / (2 * breakSpan);
  for (let i = 0; i < height.length; i++) {
    const h = height[i];
    const j = 4 * (offset + (i % size) + Math.floor(i / size) * width);
    data[j + 1] = data[j + 2] = 128;
    if (!h) continue;
    const dx = (height[i + 1] - height[i - 1]) * slope;
    const dy = (height[i + size] - height[i - size]) * slope;
    const scale = 127 / Math.hypot(dx, dy, 1);
    const cavity = (step: number) =>
      h -
      0.25 *
        (height[i - step] +
          height[i + step] +
          height[i - size * step] +
          height[i + size * step]);
    const occlusion = 4 * cavity(1) + 2 * cavity(3) + 0.75 * cavity(7);
    data[j] = 255 * h;
    data[j + 1] = 128 + dx * scale;
    data[j + 2] = 128 + dy * scale;
    // On glass, curvature picks out the bright ridges between smooth cuts.
    const shade = obsidian
      ? 0.5 - 1.95 * occlusion + 0.08 * clamp(1 - 5 * h)
      : (0.69 - 0.77 * h) * (1 - 2.35 * occlusion + 0.4 * (random() - 0.5));
    data[j + 3] = 255 * clamp(shade);
  }
}

// Four concrete and four glass breaks share one instanced draw. R holds
// depth, GB the tangent normal and A the cavity and ridge shading.
let atlas: Uint8Array | undefined;
function brokenStone() {
  if (!atlas) {
    atlas = new Uint8Array(width * size * 2 * 4);
    for (let i = 0; i < 4; i++) {
      carve(atlas, i, false);
      carve(atlas, i, true);
    }
  }
  const map = new DataTexture(atlas, width, size * 2);
  map.generateMipmaps = true;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// Step into the height field along the eye ray. Pin the outside edge to
// the wall and let the nearer lip hide the far side at grazing angles.
const relief = /* glsl */ `
  const vec2 tile = vec2(.25,.5);
  vec2 uv = (vPatch.xy + vNormalMapUv)*tile;
  vec2 du = dFdx(vNormalMapUv), dv = dFdy(vNormalMapUv);
  vec2 dx = du*tile, dy = dv*tile;
  vec4 stone = textureGrad(normalMap,uv,dx,dy);
  if (stone.r < .035 || length(vNormalMapUv-.5)>.47) discard;
  vec3 eye = vViewPosition * tbn;
  vec2 path = -eye.xy / max(.15*length(eye),eye.z) * ${depth / breakSpan};
  float footprint = max(length(du),length(dv));
  if(length(path) > footprint){
    float stepSize = 1./clamp(length(path)/footprint,4.,20.);
    path *= tile;
    float t = 0.;
    for(int j=0;j<20;j++){
      t += stepSize;
      if(textureGrad(normalMap,uv+path*t,dx,dy).r<=t) break;
    }
    // Refine steep edges to avoid bands from the coarse ray steps.
    for(int j=0;j<4;j++) {
      stepSize *= .5;
      float mid = t-stepSize;
      if(textureGrad(normalMap,uv+path*mid,dx,dy).r<=mid) t=mid;
    }
    stone = textureGrad(normalMap,uv+path*t,dx,dy);
  }
  if (vPatch.z > .5) {
    float ridge = smoothstep(.6,.98,stone.a);
    diffuseColor.rgb *= vec3(.007,.01,.015)*(1.-stone.r) + vec3(.34,.36,.38)*ridge;
  } else {
    diffuseColor.rgb *= vec3(1.,.935,.84)*(.035+stone.a);
  }
`;

export function stoneBreakBatch(capacity: number, environment?: Texture) {
  const material = new MeshStandardMaterial({
    normalMap: brokenStone(),
    envMap: environment ?? null,
    envMapIntensity: 2.25,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    const varying = "varying vec3 vPatch;\n";
    shader.vertexShader =
      "attribute vec2 stonePatch;\n" +
      varying +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
       vPatch.xy = vec2(mod(stonePatch.x,2.)+2.*stonePatch.y,floor(stonePatch.x*.5));
       vPatch.z = stonePatch.y;
       if (stonePatch.x < 0.) gl_Position = vec4(2.,2.,2.,1.);`,
      );
    shader.fragmentShader =
      varying +
      shader.fragmentShader
        .replace("#include <normal_fragment_begin>", "")
        .replace(
          "#include <map_fragment>",
          "#include <normal_fragment_begin>\n" + relief,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,.20,vPatch.z);`,
        )
        .replace(
          "#include <lights_fragment_maps>",
          `if (vPatch.z > .5) {
            #include <lights_fragment_maps>
            // The fresh glass absorbs most diffuse light. Polish picks
            // out the bright ceiling panels and the sharp exposed ridges.
            iblIrradiance *= .12;
            radiance *= radiance*mix(vec3(.95,1.,1.12),vec3(.3,.38,.56),stone.r*stone.r);
          }`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        vec2 slope = stone.gb*2.-1.;
        normal = normalize(tbn*vec3(slope,sqrt(max(.001,1.-dot(slope,slope)))));
      `,
        );
  };
  const mesh = new InstancedMesh(
    new PlaneGeometry(breakSpan, breakSpan),
    material,
    capacity,
  );
  mesh.geometry.setAttribute(
    "stonePatch",
    new InstancedBufferAttribute(new Float32Array(capacity * 2), 2),
  );
  mesh.name = "props:stone-breaks";
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}
