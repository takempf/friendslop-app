import {
  DataTexture,
  IcosahedronGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RedFormat,
  RepeatWrapping,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BALL_RADIUS } from "@/constants/basketball";
import { randomStream } from "@/level/geometry";
import { applyPanelLighting } from "@/level/lighting";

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

// Work in ball space so the channels and grain follow the player's spin.
// Two great circles and two bowed seams divide the cover into eight panels.
const leather = /* glsl */ `
  vec3 p = normalize(vBall);
  float y3 = p.y * p.y * p.y;
  float arc = (abs(p.z) - length(vec2(p.x, .28 * y3))) * .7071;
  float valve = distance(p, vec3(0., -.48, .87727));
  float seam = min(min(abs(p.x), abs(p.z)), min(abs(arc), max(0., valve - .021)));
  // Filter both edges of the channel when it becomes narrower than a pixel.
  float aa = max(.0001, .42 * length(fwidth(p)));
  float rubber = smoothstep(-aa, aa, seam + .018) - smoothstep(-aa, aa, seam - .018);
  float lip = smoothstep(.013 - aa, .049 + aa, seam);

  // Blend three projections to keep the pebble size even at the poles.
  vec3 w = p * p;
  w *= w;
  w /= dot(w, vec3(1.));
  vec3 uvw = p * 2.9;
  float grain = dot(w, vec3(texture2D(pebbles,uvw.yz).r,
                            texture2D(pebbles,uvw.zx).r,
                            texture2D(pebbles,uvw.xy).r));
  float cover = (.81 + .38 * grain) * (.44 + .56 * lip);
  cover *= 1. + .025 * sign(p.x * p.z * arc);
  vec3 lining = vec3(.024, .020, .018) * (.6 + .4 * smoothstep(0., .01, seam));
  lining += vec3(.03) * (1. - smoothstep(.019, .034, valve));
  lining *= smoothstep(.009 - aa, .009 + aa, valve);
  diffuseColor.rgb = mix(diffuseColor.rgb * cover, lining, rubber);
  float relief = lip * (.00155 + grain * .00030);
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
  roughnessFactor = mix(.73 - grain * .2, .53, rubber);
`;

export function createBasketball() {
  const sphere = new IcosahedronGeometry(BALL_RADIUS, 7);
  sphere.deleteAttribute("uv");
  const geometry = mergeVertices(sphere);
  const grain = pebbleGrain();
  const material = new MeshStandardMaterial({
    color: "#df5b1a",
    roughness: 0.65,
  });
  material.onBeforeCompile = (shader) => {
    applyPanelLighting(shader);
    shader.uniforms.pebbles = { value: grain };
    const varying = "varying vec3 vBall;\n";
    shader.vertexShader =
      varying +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvBall = position;",
      );
    shader.fragmentShader =
      varying +
      "uniform sampler2D pebbles;\n" +
      shader.fragmentShader
        .replace("#include <map_fragment>", leather)
        .replace("#include <normal_fragment_maps>", emboss);
  };
  return {
    geometry,
    material,
    dispose() {
      geometry.dispose();
      material.dispose();
      grain.dispose();
    },
  };
}
