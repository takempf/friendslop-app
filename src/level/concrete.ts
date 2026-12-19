import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  Vector4,
} from "three";
import { randomStream } from "./geometry";

const size = 512;
const count = size * size;

// Periodic value noise. Long, narrow cells leave a faint print from the
// plywood mould beneath the finer cement and exposed aggregate.
function layer(
  field: Float32Array,
  w: number,
  h: number,
  gain: number,
  rand: () => number,
) {
  const cells = Float32Array.from(
    { length: w * h },
    () => (rand() - 0.5) * gain,
  );
  for (let y = 0; y < size; y++) {
    const v = (y * h) / size,
      row = Math.floor(v),
      b = v - row,
      t = b * b * (3 - 2 * b);
    const r = row * w,
      next = ((row + 1) % h) * w;
    for (let x = 0; x < size; x++) {
      const u = (x * w) / size,
        col = Math.floor(u),
        a = u - col,
        s = a * a * (3 - 2 * a);
      const right = (col + 1) % w;
      const lo = cells[r + col] * (1 - s) + cells[r + right] * s;
      const hi = cells[next + col] * (1 - s) + cells[next + right] * s;
      field[y * size + x] += lo * (1 - t) + hi * t;
    }
  }
}

function texture(data: Uint8Array) {
  const map = new DataTexture(data, size, size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// Generate once per palette. All rooms use the same metre scale, with a
// much shallower surface profile on the ground and sealed tank lining.
export function concreteMaps() {
  const rand = randomStream(316);
  const paste = new Float32Array(count);
  for (const [p, gain] of [
    [5, 6],
    [13, 7],
    [32, 7],
    [87, 9],
    [220, 10],
  ])
    layer(paste, p, p, gain, rand);
  layer(paste, 96, 5, 6, rand);
  layer(paste, 320, 22, 5, rand);
  const relief = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const grain = rand() + rand() - 1;
    relief[i] = paste[i] * 0.002 + grain * 0.055;
    paste[i] += grain * 16;
  }
  // Sparse pinholes with a raised lip. Wrap the stamp across texture edges.
  const at = (x: number, y: number) =>
    ((y + size) % size) * size + ((x + size) % size);
  for (let i = 0; i < 1220; i++) {
    const x = rand() * size,
      y = rand() * size;
    const radius = 0.42 + 1.85 * rand() ** 5;
    for (let j = Math.floor(y) - 3; j <= y + 3; j++)
      for (let k = Math.floor(x) - 3; k <= x + 3; k++) {
        const d = Math.hypot(j - y, k - x) / radius;
        if (d > 1.42) continue;
        const pit =
          Math.max(0, 1 - d * d) -
          0.12 * Math.max(0, 1 - 2.4 * Math.abs(d - 1));
        const index = at(k, j);
        relief[index] -= 0.39 * pit;
        paste[index] -= 49 * pit;
      }
  }
  const albedo = new Uint8Array(count * 4),
    normals = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const x = i % size,
      y = Math.floor(i / size);
    const dx = relief[at(x - 1, y)] - relief[at(x + 1, y)];
    const dy = relief[at(x, y - 1)] - relief[at(x, y + 1)];
    const scale = 127 / Math.sqrt(1 + dx * dx + dy * dy);
    const base = 162 + paste[i];
    albedo[i * 4] = base + 4;
    albedo[i * 4 + 1] = base + 2;
    albedo[i * 4 + 2] = base - 2;
    albedo[i * 4 + 3] = 255;
    normals[i * 4] = 128 + dx * scale;
    normals[i * 4 + 1] = 128 + dy * scale;
    normals[i * 4 + 2] = 128 + scale;
    normals[i * 4 + 3] = 255;
  }
  const map = texture(albedo);
  map.colorSpace = SRGBColorSpace;
  return { map, normalMap: texture(normals) };
}

// Use a second, rotated footprint for the slow change of colour over a pour.
// A coarse mip keeps the aggregate confined to its true physical scale.
export const cementVariation = /* glsl */ `
  vec2 pourUv=mat2(.189,.107,-.107,.189)*vMapUv;
  float pour=textureLod(map,pourUv,3.8).g-.37;
  diffuseColor.rgb*=1.+pour*1.12;
`;

const formwork = /* glsl */ `
  varying vec4 vForm;

  // Coordinates and sheet dimensions in metres. Filter before wrapping to
  // preserve the width of a hairline in the distance and at grazing angles.
  float shutterFinish(vec4 form){
    vec2 footprint=max(fwidth(form.xy),vec2(.0001));
    if(form.z<=0.) {
      if(form.w<=0.)return 1.;
      // Only the fundamental survives at a distance. Fade to the mean
      // before one period shrinks below two pixels.
      float contrast = 1. - smoothstep(.17, .5, footprint.x);
      return 1. + .31 * form.w * contrast * cos(PI2 * form.x);
    }
    vec2 panel=form.xy/form.zw;
    vec2 folded=(fract(panel+.5)-.5)*form.zw;
    vec2 edge=abs(folded);
    vec2 cut=clamp((.005-edge)/footprint+.5,vec2(0.),min(vec2(1.),.01/footprint));
    float joint=max(cut.x,cut.y);
    float lip=clamp((.0035-abs(folded.y+.009))/footprint.y+.5,0.,min(1.,.007/footprint.y));

    // Shallow circular recesses around the four filled form ties.
    vec2 tie=edge-vec2(.34,.32);
    float r=length(tie);
    float aa=max(footprint.x,footprint.y);
    float hole=clamp((.027-r)/aa+.5,0.,1.)*min(1.,.0029/(footprint.x*footprint.y));
    float plug=1.-smoothstep(.017,.022,r);
    float recess=hole*(.61-.27*plug+.18*clamp(tie.y*sign(folded.y)*40.,-1.,1.));
    vec2 sheet=floor(panel);
    float tint=fract(dot(sheet,vec2(.75487,.56984))+.24)-.5;
    return 1.+.084*tint-.6*joint+.18*lip-recess;
  }
`;

export function castConcrete({
  map,
  normalMap,
}: ReturnType<typeof concreteMaps>) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    map,
    normalMap,
    normalScale: new Vector2(0.78, 0.78),
    roughness: 0.78,
  });
  const viewport = new Vector4();
  material.onBeforeRender = (renderer) => renderer.getCurrentViewport(viewport);
  material.customProgramCacheKey = () => "cast-concrete";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sceneViewport = { value: viewport };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 form;\nvarying vec4 vForm;\nuniform vec4 sceneViewport;",
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `#include <beginnormal_vertex>
        vForm = form;
        float flatten = 0.;
        if (form.z == 0. && form.w > 0.) {
          // Six facets per rib. Blend out the actual relief as each facet
          // approaches a pixel, accounting for zoom and the viewing angle.
          vec3 eye = cameraPosition - vec3(form.y, position.yz);
          float focal = .5 * sceneViewport.w * projectionMatrix[1][1];
          float pixels = focal * form.w * abs(eye.x) / max(dot(eye, eye), .001);
          flatten = 1. - smoothstep(7., 15., pixels);
          objectNormal = normalize(mix(normal, vec3(sign(normal.x), 0., 0.), flatten));
          vColor.rgb = mix(vColor.rgb, vec3(.73), flatten);
          vForm.w = flatten;
        }`,
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed.x = mix(position.x, form.y, flatten);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + formwork)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        ${cementVariation}
        diffuseColor.rgb*=shutterFinish(vForm);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor+=clamp((.37-sampledDiffuseColor.g)*.8,-.08,.14);`,
      );
  };
  return material;
}
