import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { grainField } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";
import { impactSeed } from "@/gameplay/impacts/impactSurface";

// Zero is an ordinary vertex (intact veneer, hardware or a non-wood bore).
export function woodPatch(id: string) {
  return 1 + (impactSeed(id) % 4);
}

const size = 256;
const stride = 2 * size;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Bake four torn profiles. Each bundle of fibres can split independently
// above and below the bore. The longest tears peel back to a fine point.
function bake() {
  const pixels = new Uint8Array(stride * stride * 4);
  const height = new Float32Array(size * size);
  const rand = randomStream(2503);
  for (let tile = 0; tile < 4; tile++) {
    const start = (tile % 2) * size + Math.floor(tile / 2) * size * stride;
    const grain = grainField(
      size,
      [
        [9, 0.8],
        [23, 0.4],
        [67, 0.2],
      ],
      rand,
    );
    const strands = Float32Array.from({ length: size }, () => rand() - 0.5);
    const splits = [];
    const tear = () => 0.012 + 0.23 * rand() ** 2;
    let left = -0.36;
    while (left < 0.36) {
      const width = 0.009 + 0.045 * rand();
      splits.push({ left, width, top: tear(), bottom: tear(), lift: rand() });
      left += width;
    }
    const skew = (rand() - 0.5) * 0.19;
    for (let j = 0; j < size; j++) {
      const y = (j + 0.5) / size - 0.5;
      let k = 0;
      for (let i = 0; i < size; i++) {
        const p = j * size + i;
        const at = (start + j * stride + i) * 4;
        const x = (i + 0.5) / size - 0.5;
        const u = x + skew * y + 0.014 * grain[p];
        while (k + 1 < splits.length && u >= splits[k + 1].left) k++;
        const { left, width, top, bottom, lift } = splits[k];
        const across = (u - left) / width;
        const fibre = strands[Math.floor((0.5 + u) * size) & (size - 1)];
        const noise = grain[p] + 0.22 * fibre + 0.12 * (rand() - 0.5);
        const r = Math.hypot(x, y * 0.94) + 0.066 * noise;
        const bore = r - 0.164 + 0.049 * (lift - 0.5) + 0.03 * fibre;
        const slope = clamp((bore + 0.018) / 0.046);
        const ridge = 1 - Math.abs(2 * across - 1);
        const tip =
          (y > 0 ? top : bottom) * clamp(1 - 12 * u * u) * clamp(ridge + 0.1);
        const edge = Math.min(
          0.235 + tip + 0.032 * lift - r,
          0.475 - Math.abs(y),
        );
        const cut = clamp(edge * 110);
        const split = clamp(1 - ridge * 4) * clamp((r - 0.16) * 20);
        const peel = slope * cut;
        // Shattered end grain catches light partway down the inner wall.
        const wall = clamp((bore + 0.087) * 16);
        height[p] =
          6 * (wall - 1) +
          6 * (slope - 1) +
          peel * (3.6 * lift + across - 2.8 * split + noise);
        const inside =
          0.15 + wall * (0.27 + lift * 0.14 + noise * 0.22 - y * 0.61);
        const exposed =
          0.64 +
          0.29 * lift +
          0.22 * noise +
          0.16 * fibre -
          0.34 * split +
          0.09 * ridge -
          0.16 * (1 - cut);
        const shade = (1 - slope) * inside + slope * exposed;
        pixels[at + 2] = 255 * clamp(shade);
        pixels[at + 3] = 255 * cut;
      }
    }
    // Tangent-space XY in RG, wood value in B, coverage in A. Neutral
    // normals outside the cut keep the mipmapped silhouette clean.
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const p = j * size + i;
        const at = (start + j * stride + i) * 4;
        if (!pixels[at + 3]) {
          pixels[at] = pixels[at + 1] = 128;
          continue;
        }
        const dx = height[p - 1] - height[p + 1];
        const dy = height[p - size] - height[p + size];
        const scale = 127 / Math.hypot(dx, dy, 2.6);
        pixels[at] = 128 + dx * scale;
        pixels[at + 1] = 128 + dy * scale;
      }
    }
  }
  return pixels;
}

let data: Uint8Array | undefined;
export function woodImpactMap() {
  const map = new DataTexture((data ??= bake()), stride, stride);
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Use the same cutout on instanced hits, folded edges and damaged boards.
// Keep the original UVs for the tangent frame, independent of grainOffset.
export function shadeWoodImpact(shader: WebGLProgramParametersWithUniforms) {
  shader.vertexShader =
    "attribute float woodPatch; varying float vWoodPatch;\n" +
    shader.vertexShader.replace(
      "#include <uv_vertex>",
      "#include <uv_vertex>\nvWoodPatch = woodPatch;",
    );
  shader.fragmentShader =
    "varying float vWoodPatch;\n" +
    shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
      vec2 tilt = vec2(0.);
      if (vWoodPatch > .5) {
        vec2 uv = vNormalMapUv;
        if (any(greaterThan(abs(uv-.5),vec2(.5)))) discard;
        float tile = floor(vWoodPatch-.5);
        vec2 offset = vec2(mod(tile,2.),floor(tile*.5));
        vec4 wood = texture2D(normalMap,(uv+offset)*.5);
        if (wood.a < .42) discard;
        tilt = wood.rg*2.-1.;
        vec3 tone = mix(vec3(.58,.22,.08),vec3(1.,.78,.43),wood.b);
        diffuseColor.rgb *= tone * wood.b * wood.b;
      } else {
        #include <map_fragment>
      }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
      if (vWoodPatch > .5) {
        normal = normalize(tbn * vec3(tilt,sqrt(max(.01,1.-dot(tilt,tilt)))));
      }`,
      );
}
