import {
  DataTexture,
  EquirectangularReflectionMapping,
  LinearFilter,
  Vector3,
} from "three";
import { WeaponMesh } from "./weaponMesh";
import { falcon, slide } from "./falcon";
import { cmp } from "./cmp";
import { dragon } from "./dragon";
import type { WeaponId } from "./weapons";

export const boreY = 0.016;

// Reach the rear stop within one 60 Hz frame, dwell briefly and spring
// forward before the next trigger press can fire.
export function slideTravel(age: number) {
  if (age <= 0 || age >= 0.105) return 0;
  const stroke = 0.038;
  if (age < 0.016) return stroke * (1 - (1 - age / 0.016) ** 2);
  const progress = Math.max(0, (age - 0.026) / 0.079);
  return stroke * 0.5 * (1 + Math.cos(progress * Math.PI));
}

// A local reflection map gives the chrome bright ceiling panels, a dark
// horizon and a soft floor bounce even when dynamic shadows are disabled.
export function gunEnvironment() {
  const w = 256,
    h = w / 2;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const elevation = (y + 0.5) / h;
      const panel = elevation > 0.64 && elevation < 0.91 && x % 32 < 26;
      const band = elevation > 0.47 && elevation < 0.52;
      const light = panel
        ? 255
        : band
          ? 8
          : elevation < 0.47
            ? 28 + 74 * elevation
            : 50 + 65 * (1 + Math.cos((x * Math.PI) / 32));
      pixels.set(
        [light * 0.92, light, Math.min(255, light * 1.08), 255],
        4 * (x + w * y),
      );
    }
  const map = new DataTexture(pixels, w, h);
  map.mapping = EquirectangularReflectionMapping;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function gunModel(weapon: WeaponId) {
  const kit = new WeaponMesh();
  const build = { falcon9: falcon, dragon, cmp150: cmp };
  build[weapon](kit);
  const body = kit.finish();
  const moving = weapon === "falcon9" ? slide() : undefined;
  body.computeBoundingBox();
  const bounds = body.boundingBox!.clone();
  if (moving) {
    moving.computeBoundingBox();
    bounds.union(moving.boundingBox!);
  }
  const center = bounds.getCenter(new Vector3()).toArray();
  const halfSize = bounds.getSize(new Vector3()).multiplyScalar(0.5).toArray();
  return { body, slide: moving, center, halfSize };
}
