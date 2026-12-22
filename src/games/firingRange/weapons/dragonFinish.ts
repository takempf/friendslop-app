import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { SRGBColorSpace, TextureLoader, type Texture } from "three";
import colorUrl from "@/assets/models/weapons/Dragon-color.webp";
import finishUrl from "@/assets/models/weapons/Dragon-finish.webp";

export const dragonMaps = [colorUrl, finishUrl];

// Blender's glTF exporter already inverts V. Only the tint is sRGB.
// The second image stores linear height, roughness and metalness in RGB.
export function dragonFinish(color: Texture, finish: Texture) {
  color.colorSpace = SRGBColorSpace;
  for (const map of [color, finish]) {
    map.flipY = false;
    map.anisotropy = 4;
  }
  return { color, finish };
}

export function useDragonFinish() {
  const [color, finish] = useLoader(TextureLoader, dragonMaps);
  return useMemo(() => dragonFinish(color, finish), [color, finish]);
}
