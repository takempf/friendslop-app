import { rooms } from "@/world/summit/layout";
import { metalProbe } from "@/world/summit/materials/metalProbe";
import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import {
  MeshPhysicalMaterial,
  type Vector3,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from "three";
import colorUrl from "@/assets/models/weapons/Kestrel-color.webp";
import normalUrl from "@/assets/models/weapons/Kestrel-normal.webp";
import ormUrl from "@/assets/models/weapons/Kestrel-orm.webp";

export const kestrelMaps = [colorUrl, normalUrl, ormUrl];

export function kestrelFinish(map: Texture, normalMap: Texture, orm: Texture) {
  map.colorSpace = SRGBColorSpace;
  // UVs come from glTF. Tangent normals and packed surface data stay linear.
  for (const texture of [map, normalMap, orm]) {
    texture.flipY = false;
    texture.anisotropy = 4;
  }
  // Alpha carries the rubber's weaker dielectric reflection. Keep the same
  // texture for all four channels so every part can share one material.
  return {
    map,
    normalMap,
    aoMap: orm,
    roughnessMap: orm,
    metalnessMap: orm,
    specularIntensityMap: orm,
  };
}
export function useKestrelFinish() {
  const [map, normalMap, orm] = useLoader(TextureLoader, kestrelMaps);
  return useMemo(
    () => kestrelFinish(map, normalMap, orm),
    [map, normalMap, orm],
  );
}

// The palette texture owns these two PMREMs. Keep legacy stone, props,
// targets and other weapons on their original reflection calibration.
const probes = new WeakMap<Texture, { inside: Texture; outside: Texture }>();
function reflections(owner: Texture) {
  let maps = probes.get(owner);
  if (!maps) {
    const inside = metalProbe(),
      outside = metalProbe(true);
    maps = { inside, outside };
    probes.set(owner, maps);
    function release() {
      owner.removeEventListener("dispose", release);
      probes.delete(owner);
      inside.dispose();
      outside.dispose();
    }
    owner.addEventListener("dispose", release);
  }
  return maps;
}

function indoors(p: Vector3) {
  for (const room of rooms) {
    if (p.y > room.ceiling) continue;
    for (const { center, size } of room.slabs) {
      if (
        Math.abs(p.x - center[0]) <= size[0] / 2 &&
        Math.abs(p.z - center[2]) <= size[2] / 2
      )
        return true;
    }
  }
  return false;
}

export function kestrelMaterial(
  finish: ReturnType<typeof kestrelFinish>,
  owner?: Texture,
) {
  const maps = owner && reflections(owner);
  const material = new MeshPhysicalMaterial({
    vertexColors: true,
    metalness: 1,
    ...finish,
    envMap: maps?.inside ?? null,
  });
  // Window light supplies the current room colour, including its off state.
  // Tint only bounce. The live area lights already have the lamp colour.
  const room = { value: 1 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.indoorProbe = room;
    shader.fragmentShader =
      "uniform float indoorProbe;\n" +
      shader.fragmentShader.replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
      #if defined(ROOM_LAMP_TINT) && defined(USE_ENVMAP)
        vec3 tint = mix(vec3(1.), ROOM_LAMP_TINT, .96 * indoorProbe);
        radiance *= tint;
        iblIrradiance *= tint;
      #endif`,
      );
  };
  return {
    material,
    locate(p: Vector3) {
      if (!maps) return;
      room.value = indoors(p) ? 1 : 0;
      material.envMap = room.value ? maps.inside : maps.outside;
    },
  };
}
