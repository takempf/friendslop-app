import {
  Float32BufferAttribute,
  type BufferGeometry,
  type MeshStandardMaterial,
} from "three";
import { RANGE } from "@/constants/range";
import { COURT } from "@/constants/basketball";
import { gates, panelBanks, panelPitch } from "./fixtures";
import type { Zone } from "./layout";

const falloff = (value: number, reach: number) =>
  Math.max(0, 1 - Math.abs(value) / reach) ** 2;
const gap = (value: number, halfSpan: number) =>
  Math.max(0, Math.abs(value) - halfSpan);

function panelDistance(zone: "court" | "atrium", x: number, z: number) {
  const { centers, columns, rows } = panelBanks[zone];
  let nearest = Infinity;
  for (const [u, v] of centers) {
    nearest = Math.min(
      nearest,
      Math.hypot(
        gap(x - u, (columns * panelPitch) / 2),
        gap(z - v, (rows * panelPitch) / 2),
      ),
    );
  }
  return nearest;
}

// Keep the ridges legible even without realtime shadow maps.
export function shadeConcrete(geometry: BufferGeometry, zone: Zone) {
  const { position, normal } = geometry.attributes;
  const tint = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  for (let i = 0; i < position.count; i++) {
    const depth =
      zone === "range"
        ? Math.abs(position.getX(i) - RANGE.x) - RANGE.halfWidth + 0.305
        : Math.abs(position.getX(i) - COURT.x) - COURT.halfLength;
    let light = 1;
    if (depth > -0.001) {
      // The deepest recesses of the wall see less of the sky.
      light -= Math.min(0.46, Math.max(0, depth * 5));
      light -= 0.1 * Math.abs(normal.getZ(i));
    }
    tint.setXYZ(i, light, light, light);
  }
  geometry.setAttribute("color", tint);
}

// Low-frequency indirect irradiance, sampled once on the architectural mesh.
// Distance is measured to entire coloured jambs and light trays, not point bulbs.
export function bakeSpill(geometry: BufferGeometry, zone: Zone) {
  const { position, normal } = geometry.attributes;
  const spill = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  const { court, range } = gates;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const up = normal.getY(i);
    const gold =
      falloff(z - court.center[2], 5) *
      falloff(gap(x - court.center[0], court.width / 2), 4) *
      falloff(gap(y - 3.7, 3.7), 3);
    const cobalt =
      falloff(z - range.center[2], 6) *
      falloff(gap(x - range.center[0], range.width / 2), 4) *
      falloff(gap(y - 3.7, 3.7), 3);
    let white = 0,
      warm = gold * 0.62,
      cool = cobalt * 0.84;
    if (zone !== "range") {
      const distance = panelDistance(zone, x, z);
      const wash =
        falloff(distance, 3.2) * falloff(y - panelBanks[zone].height, 5);
      white = 0.25 + 0.13 * falloff(distance, 5) + wash * 0.74;
      cool += wash * 0.05;
      if (zone === "court") {
        warm +=
          0.11 *
          falloff(y, 3.5) *
          falloff(Math.abs(x - COURT.x) - COURT.halfLength, 1.8);
      } else {
        white += falloff(x + 0.88, 1.7) * falloff(y, 1.6) * 0.54;
      }
    } else {
      const side = Math.abs(x - RANGE.x);
      const cove =
        falloff(side - RANGE.halfWidth + 0.48, 3.5) * falloff(y - 5.16, 3.2);
      const panel = gap(
        ((z - RANGE.back) % 12) - 6,
        z > RANGE.firingLine ? 4.5 : 2.25,
      );
      const wash = falloff(panel, 6) * falloff(gap(side - 5.5, 4.5), 5);
      white =
        0.22 +
        0.6 * cove +
        wash * (0.25 + 0.58 * falloff(y - RANGE.ceiling, 7));
      cool += cove * 0.11;
      warm += 0.12 * falloff(z - RANGE.firingLine, 1.6) * falloff(y, 1.4);
    }
    const gain = 0.85 + 0.15 * up;
    spill.setXYZ(
      i,
      gain * (white + warm + 0.028 * cool),
      gain * (white + 0.18 * warm + 0.22 * cool),
      gain * (1.05 * white + 0.025 * warm + cool),
    );
  }
  geometry.setAttribute("spill", spill);
}

// Evaluate the emitter integral once per vertex. Interpolate
// the two lobes independently so textures and analytic court lines still
// determine the colour at each pixel.
const panelVaryings = /* glsl */ `
  varying vec3 vPanelDiffuse;
  varying vec3 vPanelSpecular;
  varying vec3 vPanelMetal;
`;
const panelLighting = /* glsl */ `
  ReflectedLight panels = ReflectedLight(vec3(0.),vec3(0.),vec3(0.),vec3(0.));
  #if NUM_RECT_AREA_LIGHTS > 0
    PhysicalMaterial surface;
    surface.diffuseContribution = vec3(1.-metalness);
    surface.roughness = roughness;
    // Use unit reflectance for the integral, then split the Fresnel term
    // into its constant and albedo-dependent components below.
    surface.specularColorBlended = vec3(1.);
    surface.specularF90 = 1.;
    vec3 eyeDir = normalize(-mvPosition.xyz);
    vec3 panelNormal = normalize(transformedNormal);
    for(int i=0; i<NUM_RECT_AREA_LIGHTS; i++){
      RE_Direct_RectArea(rectAreaLights[i], mvPosition.xyz, panelNormal,
                          eyeDir, panelNormal, surface, panels);
    }
    vec2 lut = texture2D(ltc_2, LTC_Uv(panelNormal, eyeDir, roughness)).xy;
    float grazing = lut.y / max(lut.x, 1e-6);
    vPanelMetal = panels.directSpecular * metalness * (1. - grazing);
    vPanelSpecular = panels.directSpecular * mix(.04 * (1. - metalness), 1., grazing);
  #else
    vPanelMetal = vec3(0.);
    vPanelSpecular = vec3(0.);
  #endif
  vPanelDiffuse = panels.directDiffuse;
`;

export function applySpill(material: MeshStandardMaterial) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-spill-panels";
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 spill;\nvarying vec3 vSpill;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvSpill=spill;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSpill;")
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * vSpill;",
      );
    applyPanelLighting(shader);
  };
}

export function applyPanelLighting(
  shader: Parameters<MeshStandardMaterial["onBeforeCompile"]>[0],
) {
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
        #include <lights_pars_begin>
        #include <lights_physical_pars_fragment>
        uniform float roughness, metalness;
        ${panelVaryings}`,
    )
    .replace(
      "#include <project_vertex>",
      "#include <project_vertex>\n" + panelLighting,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <lights_physical_pars_fragment>",
      `#include <lights_physical_pars_fragment>
        #undef RE_Direct_RectArea
        ${panelVaryings}`,
    )
    .replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * vPanelDiffuse;
        reflectedLight.directSpecular += vPanelSpecular + diffuseColor.rgb * vPanelMetal;`,
    );
}
