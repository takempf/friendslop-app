import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { SRGBColorSpace, TextureLoader, type Texture } from "three";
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
