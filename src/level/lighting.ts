import {
  Float32BufferAttribute,
  type BufferGeometry,
  type Color,
  type MeshStandardMaterial,
  type Vector3,
} from "three";
import { LAB } from "@/constants/lab";
import { RANGE } from "@/constants/range";
import {
  COURT,
  RACK_CENTERS,
  RACK_DEPTH,
  RACK_DIVOT_DEPTH,
  RACK_HEIGHT,
  RACK_LINTEL,
  RACK_WIDTH,
  RACK_Z,
} from "@/constants/basketball";
import {
  gates,
  panelBanks,
  panelPitch,
  rangeBase,
  rangePanel,
  rangeStrip,
} from "./fixtures";
import type { Room, Piece, Zone } from "./layout";

const falloff = (value: number, reach: number) =>
  Math.max(0, 1 - Math.abs(value) / reach) ** 2;
const gap = (value: number, halfSpan: number) =>
  Math.max(0, Math.abs(value) - halfSpan);

// Clip the downlight to the open recess before baking. Include jambs and
// the lining at float32 precision, excluding both faces of the partition.
function rackSpill(
  x: number,
  y: number,
  z: number,
  up: number,
  racks: readonly number[],
) {
  const tolerance = 1e-5;
  const depth = Math.abs(z - RACK_Z);
  if (
    depth >= RACK_DEPTH / 2 - tolerance ||
    y > RACK_LINTEL + tolerance ||
    y < RACK_HEIGHT - RACK_DIVOT_DEPTH - tolerance ||
    up < 0
  )
    return 0;
  for (const rack of racks) {
    if (Math.abs(x - rack) <= RACK_WIDTH / 2 + tolerance)
      return falloff(depth, 1.15) * falloff(y - RACK_LINTEL, 1.95);
  }
  return 0;
}

function panelDistance(zone: keyof typeof panelBanks, x: number, z: number) {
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

// Tag broad shuttered faces before batching. Narrow piers, ribbed panels,
// the ceiling and furniture use the same cement without extra seams or ties.
export function shadeConcrete(
  geometry: BufferGeometry,
  piece: Piece,
  room: Room,
) {
  const { position, normal } = geometry.attributes;
  const form = new Float32BufferAttribute(
    new Float32Array(position.count * 4),
    4,
  );
  const color = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  const box = "center" in piece ? piece : null;
  const [w, h, d] = box?.size ?? [0, 0, 0];
  const [cx, cy, cz] = box?.center ?? [0, 0, 0];
  const fluted = "flutes" in piece;
  const width = Math.max(w, d);
  const cast = !fluted && width >= 2.7 && h >= 2 && Math.min(w, d) < 1;
  // The entrance partition is batched with the atrium, but its joints
  // turn the corner into the range. Start a full sheet at either jamb.
  const entrance = room.zone === "atrium" && cz === RANGE.entrance;
  const range = room.zone === "range" || entrance;
  const origin = entrance
    ? RANGE.x + (Math.sign(cx - RANGE.x) * gates.range.width) / 2
    : (w > d ? cx : cz) - width / 2;
  // Smaller square forms and a darker pour behind the pale peg array.
  const dropWall = room.zone === "lab" && cx === LAB.back && cast;
  const pitch = dropWall ? 2 : width / Math.max(1, Math.round(width / 3));
  const rise = dropWall ? h / 8 : h / Math.max(1, Math.round(h / 2.45));
  const { center, size } = room.floor;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const along = w > d ? x - cx : z - cz;
    const face = Math.abs(w > d ? normal.getZ(i) : normal.getX(i));
    if (cast && face > 0.99) {
      const u = (w > d ? x : z) - origin;
      if (range) form.setXYZW(i, u, y - rangeBase, rangePanel, rangePanel);
      else form.setXYZW(i, u, y - cy + h / 2, pitch, rise);
    }
    let light = 1;
    if (fluted) {
      // With no form joints, x counts unwrapped repeats for mip filtering
      // and w distinguishes fluting from plain concrete.
      form.setXYZW(i, (along / d + 0.5) * piece.flutes, 0, 0, piece.flutes);
    } else if (h > 1.9 && face > 0.99) {
      // Diffuse contact at floor returns, corners and recessed wall bays.
      const edge = width / 2 - Math.abs(along);
      light -=
        0.31 * falloff(y, 1.6) +
        0.25 * falloff(room.ceiling - y, 1.5) +
        0.16 * falloff(edge, 0.94);
      if (
        (room.zone === "range" && d > 20) ||
        (room.zone === "lab" && w > 20)
      ) {
        const bay = room.zone === "lab" ? 6 : 12;
        const pier = room.zone === "lab" ? 0.215 : 0.475;
        const offset = along + width / 2;
        const nearest = Math.abs(offset - bay * Math.round(offset / bay));
        light -= 0.31 * falloff(gap(nearest, pier), 1.2);
        if (room.zone === "range") light *= 0.88 + 0.12 * falloff(y - 5, 3.5);
      }
    }
    if (normal.getY(i) < -0.98 && y > room.ceiling - 0.5) {
      const inset = Math.min(
        size[0] / 2 - Math.abs(x - center[0]),
        size[2] / 2 - Math.abs(z - center[2]),
      );
      light *= 0.84 - 0.28 * falloff(inset, 1.8);
    }
    if (dropWall) light *= 0.54;
    color.setXYZ(i, light, light, light);
  }
  geometry.setAttribute("form", form);
  geometry.setAttribute("color", color);
}

// Low-frequency indirect irradiance, sampled once on the architectural mesh.
export function bakeSpill(
  geometry: BufferGeometry,
  zone: Zone,
  litRacks: readonly number[] = RACK_CENTERS,
) {
  const { position, normal } = geometry.attributes;
  const spill = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  const { court, range, lab } = gates;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const up = normal.getY(i);
    // The entrances are unlit. Confine reflected colour to the maple and
    // painted routes at floor level, fading before the concrete jambs.
    const floorBounce = zone === "atrium" ? falloff(y, 2) : 0;
    const gold =
      floorBounce *
      falloff(z - court.center[2], 5) *
      falloff(gap(x - court.center[0], court.width / 2), 4);
    const cobalt =
      floorBounce *
      falloff(z - range.center[2], 6) *
      falloff(x - range.center[0], range.width / 2);
    const jade =
      floorBounce *
      falloff(x - lab.center[0], 5) *
      falloff(z - lab.center[2], lab.width / 2);
    let white = 0,
      warm = gold * 0.62,
      cool = cobalt * 0.84;
    if (zone !== "range") {
      const distance = panelDistance(zone, x, z);
      const wash =
        falloff(distance, 3.2) * falloff(y - panelBanks[zone].height, 5);
      white = 0.12 + 0.11 * falloff(distance, 5) + wash * 0.74;
      // Cool skylight falls off across the reveals. The glazing runs
      // along Z in the atrium and along X in the gym.
      const windowDistance =
        zone === "court"
          ? Math.abs(COURT.z + COURT.halfWidth - z)
          : zone === "lab"
            ? Infinity
            : 14 - x;
      const daylight = falloff(windowDistance, 5) * (1 - falloff(y, 2));
      cool += wash * 0.05 + daylight * 0.1;
      white += daylight * 0.16;
      if (zone === "court") {
        // Maple bounce on vertical faces, and warm strips in the ball niches.
        const bounce = (1 - Math.abs(up)) * falloff(y, 4.2);
        warm += 0.16 * bounce;
        white += 0.12 * bounce;
        const strip = rackSpill(x, y, z, up, litRacks);
        white += 0.85 * strip;
        warm += 0.34 * strip;
      }
    } else {
      const side = Math.abs(x - RANGE.x);
      // The strip washes the inward wall below its lip. Don't light the
      // outward faces, the fronts of the piers or the housing itself.
      const cove =
        y < rangeStrip.height &&
        side > RANGE.halfWidth - rangeStrip.inset &&
        normal.getX(i) * (x - RANGE.x) < 0
          ? falloff(rangeStrip.height - y, 2.45)
          : 0;
      const panel = gap(
        ((z - RANGE.back) % 12) - 6,
        z > RANGE.firingLine ? 4.5 : 2.25,
      );
      const wash = falloff(panel, 6) * falloff(gap(side - 5.5, 4.5), 5);
      white =
        0.13 +
        1.65 * cove +
        wash * (0.25 + 0.58 * falloff(y - RANGE.ceiling, 7));
      warm += cove * 0.28;
      const counter =
        falloff(z - RANGE.firingLine - 0.27, 0.95) * falloff(y - 0.96, 1.16);
      white += 0.7 * counter;
      warm += 0.18 * counter;
      warm += 0.12 * falloff(z - RANGE.firingLine, 1.6) * falloff(y, 1.4);
    }
    const gain =
      (0.8 + 0.2 * up) * (1 - 0.38 * falloff(y, 0.85) * (1 - Math.abs(up)));
    spill.setXYZ(
      i,
      gain * (white + warm + 0.028 * cool),
      gain * (white + 0.18 * warm + 0.22 * cool + 0.54 * jade),
      gain * (1.05 * white + 0.025 * warm + cool + 0.28 * jade),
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
type Panel = {
  color: Color;
  position: Vector3;
  halfWidth: Vector3;
  halfHeight: Vector3;
};

// Three updates the view-space light records after onBeforeCompile. Pack them
// at upload time so each finish needs one uniform call instead of four per
// emitter. A black sentinel ends the loop before the idle backboard lights.
function panelUniform(uniforms: Record<string, { value: unknown }>) {
  let packed = new Float32Array(0);
  return {
    get value() {
      const lights = uniforms.rectAreaLights.value as Panel[];
      const size = 12 * lights.length;
      if (packed.length !== size) packed = new Float32Array(size);
      let offset = 0;
      for (const { color, position, halfWidth, halfHeight } of lights) {
        if (color.r === 0 && color.g === 0 && color.b === 0) continue;
        color.toArray(packed, offset);
        position.toArray(packed, offset + 3);
        halfWidth.toArray(packed, offset + 6);
        halfHeight.toArray(packed, offset + 9);
        offset += 12;
      }
      if (offset < size) packed.fill(0, offset, offset + 3);
      return packed;
    },
  };
}

const panelLighting = /* glsl */ `
  ReflectedLight panels = ReflectedLight(vec3(0.),vec3(0.),vec3(0.),vec3(0.));
  #if NUM_RECT_AREA_LIGHTS > 0
    PhysicalMaterial surface;
    // Apply metal coverage in the fragment, including the form-tie bolts.
    surface.diffuseContribution = vec3(1.);
    surface.roughness = roughness;
    // Use unit reflectance for the integral, then split the Fresnel term
    // into its constant and albedo-dependent components below.
    surface.specularColorBlended = vec3(1.);
    surface.specularF90 = 1.;
    vec3 eyeDir = normalize(-mvPosition.xyz);
    vec3 panelNormal = normalize(transformedNormal);
    for(int i=0; i<NUM_RECT_AREA_LIGHTS; i++){
      int j=4*i;
      if (all(equal(panelData[j], vec3(0.)))) break;
      RectAreaLight lamp = RectAreaLight(panelData[j], panelData[j+1], panelData[j+2], panelData[j+3]);
      RE_Direct_RectArea(lamp, mvPosition.xyz, panelNormal,
                          eyeDir, panelNormal, surface, panels);
      #ifdef BOARD_SPILL
        // Only the upright panels have supports behind them. Reuse their
        // view-space axes and radiance for a short, diffuse bounce on metal.
        vec3 toPanel = lamp.position - mvPosition.xyz;
        float d2 = dot(toPanel, toPanel);
        if (d2 < 9. && dot(lamp.halfHeight, viewMatrix[1].xyz) > .001) {
          vec3 back = cross(lamp.halfWidth, lamp.halfHeight);
          if (dot(back, toPanel) < 0.) {
            float area = 4. * length(back);
            float facing = max(0., dot(panelNormal, normalize(toPanel)));
            float falloff = (1. - smoothstep(1., 9., d2)) * area / (area + .32 + .6 * d2);
            panels.directDiffuse += lamp.color * falloff * (.045 + .10 * facing);
          }
        }
      #endif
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
        "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += material.diffuseContribution * vSpill;",
      );
    applyPanelLighting(shader);
  };
}

export function applyPanelLighting(
  shader: Parameters<MeshStandardMaterial["onBeforeCompile"]>[0],
) {
  shader.uniforms.panelData = panelUniform(shader.uniforms);
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
        #include <lights_pars_begin>
        #include <lights_physical_pars_fragment>
        uniform float roughness, metalness;
        #if NUM_RECT_AREA_LIGHTS > 0
          uniform vec3 panelData[NUM_RECT_AREA_LIGHTS * 4];
        #endif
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
        reflectedLight.directDiffuse += material.diffuseContribution * vPanelDiffuse;
        reflectedLight.directSpecular += vPanelSpecular + diffuseColor.rgb * vPanelMetal;`,
    );
}
