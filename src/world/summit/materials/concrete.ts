import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
} from "three";
import { randomStream } from "@/world/summit/architecture/geometry";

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
  const size = Math.sqrt(field.length);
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

export function grainField(
  size: number,
  octaves: [number, number][],
  random: () => number,
) {
  const field = new Float32Array(size * size);
  for (const [frequency, gain] of octaves)
    layer(field, frequency, frequency, gain, random);
  return field;
}

function texture(data: Uint8Array, width = size, height = size) {
  const map = new DataTexture(data, width, height);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.anisotropy = height === 1 ? 1 : 4;
  map.needsUpdate = true;
  return map;
}

// Fresh aggregate on small detached pieces, without the smooth cast skin.
export function aggregateMap() {
  const width = 32;
  const random = randomStream(354);
  const field = grainField(
    width,
    [
      [8, 0.35],
      [19, 0.48],
      [32, 0.62],
    ],
    random,
  );
  const data = new Uint8ClampedArray(width * width * 4);
  for (const [i, grain] of field.entries()) {
    const value = 209 + 255 * grain - (random() < 0.05 ? 110 : 0);
    data.fill(value, i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  return texture(new Uint8Array(data.buffer), width, width);
}

// One vertical rib. Its tangent-space normal and cavity shading share the
// same mip levels, fading together to a flat surface at a distance.
function fluteMap() {
  const width = 64;
  const data = new Uint8Array(width * 4);
  for (let x = 0; x < width; x++) {
    const phase = ((x + 0.5) * 2 * Math.PI) / width;
    const slope = 0.75 * Math.sin(phase);
    const scale = 127.5 / Math.hypot(1, slope);
    data[4 * x] = Math.round(127.5 + slope * scale);
    data[4 * x + 1] = 128;
    data[4 * x + 2] = Math.round(127.5 + scale);
    data[4 * x + 3] = Math.round(195 + 60 * Math.cos(phase));
  }
  return texture(data, width, 1);
}

// One 64 mm stamp for all the socket heads. Pack the tangent normal in RG,
// socket occlusion in B and metal coverage in A so they filter together.
function boltMap() {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  const hex = (x: number, y: number) =>
    Math.max(Math.abs(y), Math.abs(x) * Math.sqrt(0.75) + Math.abs(y) * 0.5);
  function height(x: number, y: number) {
    const r = Math.hypot(x, y);
    const socket = Math.max(0, Math.min(2.5, (6.8 - hex(x, y)) * 1.6));
    // A slightly crowned face with a rolled shoulder and a chamfered drive.
    return -0.004 * r * r - 0.13 * Math.max(0, r - 13) ** 2 - socket;
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) * 0.5;
      const y = (j + 0.5 - n / 2) * 0.5;
      const dx = height(x - 0.5, y) - height(x + 0.5, y);
      const dy = height(x, y - 0.5) - height(x, y + 0.5);
      const scale = 127 / Math.hypot(1, dx, dy);
      const k = 4 * (j * n + i);
      data[k] = 128 + dx * scale;
      data[k + 1] = 128 + dy * scale;
      data[k + 2] = 24 + 231 * Math.max(0, Math.min(1, hex(x, y) - 5));
      data[k + 3] = 255 * Math.max(0, Math.min(1, 18 - Math.hypot(x, y)));
    }
  const map = texture(data, n, n);
  map.wrapS = map.wrapT = ClampToEdgeWrapping;
  return map;
}

// The texture repeats every two metres, just under 4 mm per texel. Store mineral
// coverage in alpha so the same mip filter integrates both stone and flecks.
export function polishedConcreteMap() {
  const rand = randomStream(902);
  const paste = grainField(
    size,
    [
      [5, 6],
      [13, 6],
      [44, 5],
      [128, 7],
      [290, 9],
    ],
    rand,
  );
  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const grain = rand() + rand() - 1;
    const mineral = rand() < 0.014 ? 0.45 + 0.55 * rand() : 0;
    const shade = 56 + paste[i] + 11 * grain + 9 * mineral;
    data[4 * i] = shade - 2;
    data[4 * i + 1] = shade;
    data[4 * i + 2] = shade + 3;
    data[4 * i + 3] = 255 * mineral;
  }
  const map = texture(data);
  map.colorSpace = SRGBColorSpace;
  return map;
}

// The floor shares the wall's normal texture at much lower relief.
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
  return {
    map,
    normalMap: texture(normals),
    fluteMap: fluteMap(),
    boltMap: boltMap(),
  };
}

// Use a second, rotated footprint for the slow change of colour over a pour.
// A coarse mip keeps the aggregate confined to its true physical scale.
const cementVariation = /* glsl */ `
  vec2 pourUv=mat2(.189,.107,-.107,.189)*vMapUv;
  float pour=textureLod(map,pourUv,3.8).g-.37;
  diffuseColor.rgb*=1.+pour*1.12;
`;

const formwork = /* glsl */ `
  varying vec4 vForm;
  uniform sampler2D fluteMap;
  uniform sampler2D boltMap;

  // Coordinates and sheet dimensions in metres. Filter before wrapping to
  // preserve the width of a hairline in the distance and at grazing angles.
  float shutterFinish(vec4 form, out vec4 bolt){
    bolt=vec4(0.);
    vec2 dx=dFdx(form.xy), dy=dFdy(form.xy);
    vec2 footprint=max(abs(dx)+abs(dy),vec2(.0001));
    if(form.z<=0.)return 1.;
    vec2 panel=form.xy/form.zw;
    vec2 folded=(fract(panel+.5)-.5)*form.zw;
    vec2 edge=abs(folded);
    vec2 cut=clamp((.005-edge)/footprint+.5,vec2(0.),min(vec2(1.),.01/footprint));
    float joint=max(cut.x,cut.y);
    float lip=clamp((.0035-abs(folded.y+.009))/footprint.y+.5,0.,min(1.,.007/footprint.y));

    // Undo the fold so all four sockets share the surface tangent frame.
    vec2 tie=(edge-vec2(.34,.32))*(2.*step(0.,folded)-1.);
    float r=length(tie);
    float aa=max(footprint.x,footprint.y);
    float hole=clamp((.027-r)/aa+.5,0.,1.)*min(1.,.0029/(footprint.x*footprint.y));
    if(r<.032 && aa<.032){
      bolt=textureGrad(boltMap,tie/.064+.5,dx/.064,dy/.064);
      bolt.a*=1.-smoothstep(.01,.032,aa);
    }
    float recess=hole*(.84-.26*smoothstep(.0175,.025,r)+.18*clamp(tie.y*40.,-1.,1.));
    vec2 sheet=floor(panel);
    float tint=fract(dot(sheet,vec2(.75487,.56984))+.24)-.5;
    return 1.+.084*tint-.6*joint+.18*lip-recess;
  }
`;

export function castConcrete({
  map,
  normalMap,
  fluteMap,
  boltMap,
}: ReturnType<typeof concreteMaps>) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    map,
    normalMap,
    normalScale: new Vector2(0.78, 0.78),
    roughness: 0.78,
  });
  material.customProgramCacheKey = () => "cast-concrete";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fluteMap = { value: fluteMap };
    shader.uniforms.boltMap = { value: boltMap };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 form;\nvarying vec4 vForm;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvForm = form;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + formwork)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        ${cementVariation}
        vec4 bolt;
        diffuseColor.rgb*=shutterFinish(vForm,bolt);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.155,.18)*bolt.b,bolt.a);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
        if (vForm.z == 0. && vForm.w > 0.) {
          vec4 rib = texture2D(fluteMap, vec2(vForm.x, .5));
          // Tilt the grain normal along the horizontal texture tangent.
          vec2 tilt = rib.rb * 2. - 1.;
          normal = normalize(normal * tilt.y + tbn[0] * tilt.x);
          diffuseColor.rgb *= rib.a;
        } else if (bolt.a > 0.) {
          vec2 tilt = bolt.rg * 2. - 1.;
          vec3 head = vec3(tilt, sqrt(max(0.,1.-dot(tilt,tilt))));
          normal = normalize(mix(normal,tbn * head,bolt.a));
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor+=clamp((.37-sampledDiffuseColor.g)*.8,-.08,.14);
        roughnessFactor=mix(roughnessFactor,.23,bolt.a);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        metalnessFactor=.94*bolt.a;`,
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `#include <lights_fragment_end>
        // Panel lights are evaluated per vertex. Approximate the ceiling
        // and floor in the curved metal without an environment lookup.
        if (bolt.a > 0.) {
          vec3 ray = reflect(-normalize(vViewPosition), normal);
          float up = dot(ray, viewMatrix[1].xyz);
          float room = .21 - .16*smoothstep(-.35,0.,up)
                     + .32*smoothstep(-.04,.36,up) + 1.45*smoothstep(.46,.94,up);
          reflectedLight.indirectSpecular += room * diffuseColor.rgb * metalnessFactor;
        }`,
      );
  };
  return material;
}
