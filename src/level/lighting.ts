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
export function shadeConcrete(geometry: BufferGeometry) {
  const { position, normal } = geometry.attributes;
  const tint = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  for (let i = 0; i < position.count; i++) {
    const depth = Math.abs(position.getX(i) - COURT.x) - COURT.halfLength;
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
      falloff(x - range.center[0], 6) *
      falloff(gap(z - range.center[2], range.width / 2), 4) *
      falloff(gap(y - 2.8, 2.8), 3);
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
        white += falloff(z + 28.9, 1.7) * falloff(y, 1.6) * 0.54;
      }
    } else {
      const side = Math.abs(z - RANGE.z);
      const band =
        falloff(side - RANGE.halfWidth + 0.4, 3.2) * falloff(y - 2.7, 2.7);
      cool += band * 0.74 + 0.2 * falloff(gap(x + 7, 2), 3.2);
      // Larger panels over the firing line, narrow pools every four metres downrange.
      const strip = falloff(gap(((x - RANGE.back) % 4) - 2, 0.7), 1.9);
      const overhead = x > RANGE.firingLine ? 0.88 : 0.6 * strip;
      white = 0.19 + overhead * (0.48 + 0.52 * falloff(y - RANGE.ceiling, 6));
      warm += 0.32 * falloff(x - RANGE.firingLine, 1.6) * falloff(y, 1.4);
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

export function applySpill(material: MeshStandardMaterial) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-spill";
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
  };
}
