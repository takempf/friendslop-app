import {
  Color,
  DataTexture,
  IcosahedronGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RedFormat,
  RepeatWrapping,
  type Texture,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BALL_RADIUS } from "@/constants/basketball";
import { randomStream } from "@/world/summit/architecture/geometry";
import { applyPanelLighting } from "@/world/summit/lighting/lighting";

// Staggered, slightly irregular leather pebbles. Wrap each stamp across the
// tile boundary so the mip chain averages to a smooth surface at a distance.
function pebbleGrain() {
  const size = 128;
  const data = new Uint8Array(size * size);
  const random = randomStream(24);
  for (let row = 0; row < size; row += 8) {
    for (let col = 0; col < size; col += 8) {
      const cx = col + (row % 16 ? 4 : 0) + random() * 2 - 1;
      const cy = row + random() * 2 - 1;
      const radius = 3.6 + random() * 0.8;
      const height = 210 + random() * 45;
      for (let y = Math.floor(cy) - 4; y <= cy + 4; y++) {
        for (let x = Math.floor(cx) - 4; x <= cx + 4; x++) {
          const r2 = ((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius);
          if (r2 >= 1) continue;
          const index = ((y + size) % size) * size + ((x + size) % size);
          data[index] = Math.max(data[index], height * (1 - r2 * r2));
        }
      }
    }
  }
  const map = new DataTexture(data, size, size, RedFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// The two outlines of the supplied SVG in its original 1011 x 542.03 units.
// The left stroke is a notched rectangle. Unfold the chevron around its
// centre line to give both diagonal strokes the same antialiased edges.
const logo = /* glsl */ `
  float ballMark(vec2 local, float aa) {
    const float scale = 1011. / .76;
    vec2 q = local * scale + vec2(505.5, 271.015);
    float stem = max(max(-q.x, q.x - 423.773), max(-q.y, q.y - 541.516));
    stem = max(stem, min(218.284 - q.x, q.y - 205.488));
    float x = q.x - abs(q.y - 271.642);
    float chevron = max(max(449.012 - x, x - 739.616) * .707107,
                        max(.258 - q.y, q.y - 542.03));
    return 1. - smoothstep(-aa * scale, aa * scale, min(stem, chevron));
  }
`;

// Work in ball space so the channels, panels and print rotate together.
const leather = /* glsl */ `
  vec3 p = normalize(vBall);
  float arc = (abs(p.z) - length(vec2(p.y, .28 * p.x * p.x * p.x))) * .7071;
  float valve = distance(p, vec3(-.48, 0., .87727));
  float seam = min(min(abs(p.y), abs(p.z)), min(abs(arc), max(0., valve - .021)));
  // Filter both edges of the channel when it becomes narrower than a pixel.
  float aa = max(.0001, .42 * length(fwidth(p)));
  float width = .018 + .005 * metalness;
  float channel = smoothstep(-aa, aa, seam + width) - smoothstep(-aa, aa, seam - width);
  float lip = smoothstep(width - .005 - aa, width + .031 + aa, seam);
  // Crossing any seam switches panels. Print the mark halfway between
  // the equator and the bowed channel, then repeat it a half turn away.
  vec3 sides = smoothstep(vec3(-aa), vec3(aa), vec3(p.y, p.z, arc)) * 2. - 1.;
  float panel = .5 - .5 * sides.x * sides.y * sides.z;
  float latitude = dot(p.yz, vec2(.9238795, -.3826834));
  float mark = ballMark(vec2(p.x, p.z < 0. ? latitude : -latitude), aa);
  float trim = max(mark, channel);

  // Blend three projections to keep the pebble size even at the poles.
  vec3 w = p * p;
  w *= w;
  w /= dot(w, vec3(1.));
  vec3 uvw = p * 2.9;
  float grain = dot(w, vec3(texture2D(pebbles,uvw.yz).r,
                            texture2D(pebbles,uvw.zx).r,
                            texture2D(pebbles,uvw.xy).r));
  float cover = (.84 + .42 * grain) * (.44 + .56 * lip);
  vec3 base = mix(diffuseColor.rgb, alternate, panel) * cover;
  vec3 ink = trimColor * mix(.8 + .2 * smoothstep(0., .01, seam), .94 + .12 * grain, mark);
  diffuseColor.rgb = mix(base, ink, trim) * smoothstep(.009 - aa, .009 + aa, valve);
  float relief = lip * (.00155 + grain * mix(.00036, .00009, mark));
`;

// Convert the physical height gradient into a view-space normal without UV
// tangents or a second texture. The recessed channel has a smoother lining.
const emboss = /* glsl */ `
  vec3 dx = dFdx(-vViewPosition);
  vec3 dy = dFdy(-vViewPosition);
  vec3 u = cross(dy, normal);
  vec3 v = cross(normal, dx);
  vec3 gradient = u * dFdx(relief) + v * dFdy(relief);
  normal = normalize(normal * max(1e-12, dot(dx, u)) - gradient);
  metalnessFactor *= trim;
  roughnessFactor = mix(.76 - grain * .22, .54 - metalness * .30, trim);
`;

// Slot order is identical on both racks and is independent of ownership.
const skins = [
  {
    name: "Black and gold",
    primary: "#1c1c21",
    secondary: "#1c1c21",
    trim: "#f0ad54",
    metal: 0.9,
    roll: -0.24,
  },
  {
    name: "Pastel",
    primary: "#ffadbf",
    secondary: "#b398e0",
    trim: "#261d2c",
    metal: 0,
    roll: 0.04,
  },
  {
    name: "Orange and white",
    primary: "#ff5621",
    secondary: "#f7f9ff",
    trim: "#1f1b23",
    metal: 0,
    roll: -0.035,
  },
  {
    name: "Classic",
    primary: "#df5b1a",
    secondary: "#df5b1a",
    trim: "#251e1a",
    metal: 0,
    roll: 0.17,
  },
];

const competition = {
  name: "3PT competition",
  primary: "#1542a4",
  secondary: "#f2f8ff",
  trim: "#ffba38",
  metal: 0.8,
  roll: 0.08,
};

function coverMaterial(
  skin: (typeof skins)[number],
  grain: DataTexture,
  environment?: Texture,
) {
  const material = new MeshStandardMaterial({
    name: skin.name,
    color: skin.primary,
    roughness: 0.65,
    metalness: skin.metal,
    envMap: skin.metal ? (environment ?? null) : null,
    envMapIntensity: 1.3,
  });
  const alternate = new Color(skin.secondary);
  const trimColor = new Color(skin.trim);
  material.customProgramCacheKey = () =>
    skin.metal ? "basketball-metal" : "basketball";
  material.onBeforeCompile = (shader) => {
    // Only the gold has a per-pixel mix of metal and rubber. Use Three's
    // full area-light BRDF there and keep the vertex path for painted balls.
    if (!skin.metal) applyPanelLighting(shader);
    shader.uniforms.pebbles = { value: grain };
    shader.uniforms.alternate = { value: alternate };
    shader.uniforms.trimColor = { value: trimColor };
    const varying = "varying vec3 vBall;\n";
    shader.vertexShader =
      varying +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvBall = position;",
      );
    shader.fragmentShader =
      varying +
      "uniform sampler2D pebbles;\nuniform vec3 alternate, trimColor;\n" +
      logo +
      shader.fragmentShader
        .replace("#include <map_fragment>", leather)
        .replace("#include <normal_fragment_maps>", emboss);
  };
  return material;
}

export function createBasketballs(environment?: Texture) {
  const sphere = new IcosahedronGeometry(BALL_RADIUS, 7);
  sphere.deleteAttribute("uv");
  const geometry = mergeVertices(sphere);
  const grain = pebbleGrain();
  const covers = [...skins, competition].map((skin) => ({
    material: coverMaterial(skin, grain, environment),
    rotation: [-0.24, 0, skin.roll] as [number, number, number],
  }));
  return {
    geometry,
    cover: (id: number) => covers[id % skins.length],
    competition: covers[skins.length],
    dispose() {
      geometry.dispose();
      for (const cover of covers) cover.material.dispose();
      grain.dispose();
    },
  };
}
