import * as THREE from "three";
import { createWoodFloorTexture } from "@/world/summit/materials/WoodFloorTexture";
import { concreteMaps, castConcrete, polishedConcreteMap } from "./concrete";
import { floorFinish } from "./floors";
import { glazing } from "./glass";
import { metalEnvironment, roomProbe } from "./reflections";
import { courtLettering, signal } from "./markings";
import { createRoomLights } from "../lighting/roomLights";
import { applySpill } from "@/world/summit/lighting/lighting";
import {
  rooms,
  type Finish,
  type Room,
  type Zone,
} from "@/world/summit/layout";
import { randomStream } from "@/world/summit/architecture/geometry";
import { veneerTexture } from "@/gameplay/props/veneer";
import { panelPitch, panelSeam } from "@/world/summit/fixtures/fixtures";

function diffuserMaterial() {
  const material = new THREE.MeshBasicMaterial({
    color: "#f8fbff",
    toneMapped: false,
  });
  material.defines = { USE_UV: "", SEAM: panelSeam / panelPitch };
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      /* glsl */ `
        // Differentiate before wrapping. Subtract the two filtered edges
        // so seams narrower than a pixel contribute fractional coverage.
        vec2 pixel = max(fwidth(vUv), vec2(.00001));
        vec2 edge = abs(fract(vUv + .5) - .5);
        vec2 cover = smoothstep(-.75, .75, (.5 * SEAM - edge) / pixel)
                   - smoothstep(-.75, .75, (-.5 * SEAM - edge) / pixel);
        cover = mix(cover, vec2(SEAM), smoothstep(.5, 1., pixel));
        float lit = (1. - cover.x) * (1. - cover.y);
        diffuseColor.rgb = mix(vec3(.025, .033, .044), diffuseColor.rgb, lit);
      `,
    );
  };
  return material;
}

// Two alternating yarns in a twill weave. The mip chain integrates them
// into the base colour at distance so there is no sparkling on the seats.
function upholstery() {
  const n = 192;
  const data = new Uint8Array(n * n * 4);
  const random = randomStream(73);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const warp = ((x >> 1) + (y >> 1)) % 4 < 2;
      const ridge = (warp ? x : y) % 2;
      const thread = 182 + (warp ? 24 : 0) + 22 * ridge + 24 * random();
      const offset = 4 * (y * n + x);
      data[offset] = thread - (warp ? 12 : 0);
      data[offset + 1] = thread;
      data[offset + 2] = thread + (warp ? 0 : 9);
      data[offset + 3] = 255;
    }
  const texture = new THREE.DataTexture(data, n, n);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// Fine recycled rubber, used for firing rests, impact mats and the bridge.
function rubberTexture() {
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  const random = randomStream(71);
  for (let i = 0; i < n * n; i++) {
    const level = 49 + random() * 13 + (random() < 0.032 ? 18 : 0);
    data.set([level, level + 4, level + 6, 255], 4 * i);
  }
  const map = new THREE.DataTexture(data, n, n);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.repeat.set(3, 3);
  map.needsUpdate = true;
  return map;
}

function obsidianTexture() {
  const size = 256;
  const random = randomStream(97);
  const values = new Float32Array(size * size);
  for (const [cells, amount] of [
    [4, 32],
    [8, 18],
    [16, 9],
    [64, 5],
    [256, 6],
  ]) {
    const grid = Float32Array.from(
      { length: cells * cells },
      () => random() - 0.5,
    );
    const at = (x: number, y: number) =>
      grid[(y % cells) * cells + (x % cells)];
    for (let i = 0; i < values.length; i++) {
      const u = ((i % size) * cells) / size,
        v = (Math.floor(i / size) * cells) / size;
      const x = Math.floor(u),
        y = Math.floor(v);
      const tx = THREE.MathUtils.smoothstep(u - x, 0, 1);
      const ty = THREE.MathUtils.smoothstep(v - y, 0, 1);
      const a = THREE.MathUtils.lerp(at(x, y), at(x + 1, y), tx);
      const b = THREE.MathUtils.lerp(at(x, y + 1), at(x + 1, y + 1), tx);
      values[i] += THREE.MathUtils.lerp(a, b, ty) * amount;
    }
  }
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < values.length; i++) {
    // The glassy stone has fine, irregular flow bands and no aggregate pits.
    const u = (i % size) / size,
      v = Math.floor(i / size) / size;
    const flow = 2 * Math.PI * (u + 2 * v) + values[i] * 0.09;
    const band = Math.cos(flow);
    const vein = Math.max(0, Math.cos(2 * flow + Math.sin(2 * Math.PI * v)));
    const level = Math.min(
      253,
      202 +
        values[i] * 0.9 +
        8 * band +
        22 * vein ** 12 +
        (random() - 0.5) * 10,
    );
    rgba[i * 4] = level;
    rgba[i * 4 + 1] = level + 1;
    rgba[i * 4 + 2] = level - 2;
    rgba[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(rgba, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// Brushed sheet and folded powder-coated cassettes both tile at two metres.
// The broad enamel fields keep the same edge spacing across adjacent parts.
function sheetMetal(brushed: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const random = randomStream(402);
  ctx.fillStyle = brushed ? "#b9c6d4" : "#f3f7ff";
  ctx.fillRect(0, 0, 256, 256);
  if (brushed) {
    for (let i = 0; i < 780; i++) {
      const length = 4 + random() * 128,
        x = random() * 256,
        y = random() * 256;
      ctx.fillStyle = i % 2 ? "#fff2" : "#22345014";
      ctx.fillRect(x, y, length, 1);
      if (x + length > 256) ctx.fillRect(x - 256, y, length, 1);
    }
  } else {
    for (const y of [0, 128]) {
      ctx.fillStyle = "#b4bfca";
      ctx.fillRect(0, y, 256, 1.4);
      ctx.fillRect(0, y, 1.4, 128);
      ctx.fillStyle = "#fff";
      ctx.fillRect(1.5, y + 1.5, 255, 1.2);
      ctx.fillRect(1.5, y + 1.5, 1.2, 126);
      for (const u of [6, 250])
        for (const v of [6, 122]) {
          ctx.fillStyle = "#a6b3bc";
          ctx.fillRect(u - 1, y + v - 1, 2.2, 2.2);
        }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

// Bake broad contact shading into a small map once. This also grounds the
// furniture when the Battery preset disables real-time shadows.
function floorOcclusion(room: Room) {
  const {
    center: [cx, , cz],
    size: [w, , d],
  } = room.floor;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.scale(256 / w, 256 / d);
  ctx.translate(-cx, -cz);
  ctx.shadowBlur = 8;
  ctx.shadowColor = "rgba(0,0,0,0.82)";
  ctx.fillStyle = "#555";
  for (const {
    center: [x, y, z],
    size: [sx, sy, sz],
  } of room.colliders) {
    if (y < 0 || y - sy / 2 > 0.4) continue;
    ctx.fillRect(x - sx / 2, z - sz / 2, sx, sz);
  }
  // Round post flanges sit on the floor outside the box collider list.
  for (const piece of room.pieces) {
    if (!("base" in piece) || piece.from[1] !== 0) continue;
    ctx.beginPath();
    ctx.arc(piece.from[0], piece.from[2], piece.base, 0, Math.PI * 2);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  // The same world-space UVs as the repeating albedo, remapped to one slab.
  map.repeat.set(2 / w, 2 / d);
  map.offset.set(0.5 - cx / w, 0.5 + cz / d);
  return map;
}

export function makePalette() {
  const environment = metalEnvironment();
  const wood = createWoodFloorTexture(),
    weave = upholstery(),
    enamel = sheetMetal(false),
    aluminum = sheetMetal(true);
  const obsidian = obsidianTexture(),
    veneer = veneerTexture(),
    concrete = concreteMaps(),
    polished = polishedConcreteMap(),
    rubber = rubberTexture();
  const pbr = (
    color: string,
    roughness: number,
    metalness = 0,
    map: THREE.Texture | null = null,
  ) => new THREE.MeshStandardMaterial({ color, roughness, metalness, map });
  const find = (zone: Zone) => rooms.find((room) => room.zone === zone)!;
  const atrium = find("atrium"),
    court = find("court"),
    range = find("range"),
    lab = find("lab");
  const logo = new THREE.TextureLoader().load("./friend-slop-3d.avif");
  logo.colorSpace = THREE.SRGBColorSpace;
  const lettering = courtLettering();
  const lighting = createRoomLights();
  function fixtures(zone: Zone) {
    const cool = diffuserMaterial();
    const warm = new THREE.MeshBasicMaterial({ toneMapped: false });
    cool.color = lighting[zone].diffuser;
    warm.color = lighting[zone].strip;
    return { cool, warm };
  }
  const emitters = {
    court: fixtures("court"),
    range: fixtures("range"),
    atrium: fixtures("atrium"),
    lab: fixtures("lab"),
  };
  const courtProbe = roomProbe(court, wood, lighting.court.tint);
  const probes = {
    court: {
      ...courtProbe,
      uniforms: {
        ...courtProbe.uniforms,
        courtLogo: { value: logo },
        courtLettering: { value: lettering },
      },
    },
    atrium: roomProbe(atrium, polished, lighting.atrium.tint),
    range: roomProbe(range, polished, lighting.range.tint),
    lab: roomProbe(lab, polished, lighting.lab.tint),
  };
  const glass = {
    court: glazing(probes.court),
    atrium: glazing(probes.atrium),
    range: glazing(probes.range),
    lab: glazing(probes.lab),
  };
  const materials: Record<
    Exclude<Finish, "glass" | "cool" | "warm">,
    THREE.Material
  > = {
    court: floorFinish(probes.court, floorOcclusion(court)),
    tile: floorFinish(
      probes.atrium,
      floorOcclusion(atrium),
      concrete.normalMap,
    ),
    lab: floorFinish(probes.lab, floorOcclusion(lab), concrete.normalMap),
    deck: floorFinish(probes.range, floorOcclusion(range), concrete.normalMap),
    green: pbr(signal.green, 0.34, 0.09),
    enamel: pbr("#ffffff", 0.26, 0.12, enamel),
    concrete: castConcrete(concrete),
    stone: pbr("#c7d0d0", 0.68, 0, concrete.map),
    plywood: pbr("#d4a26e", 0.83, 0, veneer),
    rubber: pbr("#ffffff", 0.86, 0, rubber),
    weave: new THREE.MeshStandardMaterial({
      color: "#34567a",
      map: weave,
      roughness: 0.93,
      vertexColors: true,
    }),
    graphite: new THREE.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.48,
      roughness: 0.33,
      envMap: environment,
      envMapIntensity: 0.54,
    }),
    steel: pbr("#3d4348", 0.36, 0.35),
    aluminum: pbr("#ffffff", 0.31, 0.42, aluminum),
    blue: pbr(signal.blue, 0.32, 0.09),
    orange: pbr(signal.orange, 0.31, 0.08),
    obsidian: new THREE.MeshStandardMaterial({
      color: "#42454c",
      map: obsidian,
      roughness: 0.245,
      metalness: 0.06,
      envMap: environment,
      envMapIntensity: 0.24,
    }),
  };
  for (const material of Object.values(materials)) {
    if (!(material instanceof THREE.MeshStandardMaterial)) continue;
    if (material === materials.steel || material === materials.aluminum)
      material.defines = { ...material.defines, BOARD_SPILL: 1 };
    applySpill(material);
  }
  const textures = [
    wood,
    veneer,
    logo,
    lettering,
    weave,
    rubber,
    enamel,
    aluminum,
    polished,
    concrete.map,
    concrete.normalMap,
    concrete.fluteMap,
    concrete.boltMap,
    obsidian,
  ];
  return {
    setAnisotropy(value: number) {
      for (const texture of textures) {
        if (texture.anisotropy === value) continue;
        texture.anisotropy = value;
        // TextureLoader marks the logo for upload when it finishes decoding.
        if (texture.image) texture.needsUpdate = true;
      }
    },
    materials,
    lighting,
    material(zone: Zone, finish: Finish) {
      if (finish === "glass") return glass[zone];
      if (finish === "warm" || finish === "cool") return emitters[zone][finish];
      return materials[finish];
    },
    environment,
    probes,
    glass,
    dispose() {
      environment.dispose();
      for (const probe of Object.values(probes)) {
        emitters[probe.zone].cool.dispose();
        emitters[probe.zone].warm.dispose();
        glass[probe.zone].dispose();
        probe.uniforms.roomAtlas.value.dispose();
      }
      for (const material of Object.values(materials)) material.dispose();
      for (const texture of textures) texture.dispose();
    },
  };
}
