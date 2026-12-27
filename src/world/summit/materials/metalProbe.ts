import {
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
} from "three";

// A soft source with finite angular extent, including its penumbra.
function lobe(distance: number, width: number) {
  const d = distance / width;
  return Math.exp(-d * d);
}

// Linear incident radiance for *indirect* reflection. The six live LTC
// lights already integrate the ceiling banks (1.15) in world space. Putting
// those emitters in the sky as well would count them twice. Include their
// image on the polished floor, the side washes, and the gallery opening.
// This is a fixed sample at the firing line, not a mirror or a shadow map.
export function metalProbe(outside = false) {
  const w = 256,
    h = w / 2;
  const data = new Uint16Array(w * h * 4);
  const half = DataUtils.toHalfFloat;
  for (let j = 0; j < h; j++) {
    const elevation = Math.PI * ((j + 0.5) / h - 0.5);
    const slope = Math.tan(elevation);
    const y = Math.sin(elevation);
    const horizontal = Math.cos(elevation);
    for (let i = 0; i < w; i++) {
      const yaw = 2 * Math.PI * ((i + 0.5) / w - 0.5);
      const x = Math.abs(Math.cos(yaw)),
        z = Math.sin(yaw);
      let light: number,
        warmth = 0;
      if (outside) {
        // Broad sky and ground only. The sun is already a directional light.
        light = slope > 0 ? 0.56 + 0.82 * Math.exp(-slope * 1.8) : 0.105;
        warmth = slope > 0 ? -1.8 : 0.45;
      } else {
        // Use direction cosines so the pole, wall corners and floor
        // return are continuous. Long floor reflections brighten towards
        // the atrium. The counter partly screens them at the horizon.
        const side = x * horizontal;
        const rear = Math.max(0, z * horizontal);
        const floor =
          (0.078 + 0.13 * lobe(side, 0.28)) * lobe(y + 0.49, 0.41) +
          rear * (0.075 + 0.95 * lobe(side, 0.29)) * lobe(y + 0.55, 0.32);
        const wall = lobe(y - 0.38, 0.26) * (0.14 + 0.2 * side);
        const rail = lobe(y - 0.235 * side, 0.05) * side ** 3;
        const opening = rear ** 3 * lobe(y - 0.32, 0.23);
        const jamb = lobe(side - 0.46, 0.065) * opening;
        const ceiling = 0.2 * lobe(y - 0.86, 0.34) * (1 - lobe(side, 0.32));
        // Keep the lamp footprint dark. LTC supplies that light. Avoid
        // tinting the same bounce warm on one side and blue on the other.
        light =
          0.015 +
          floor +
          wall * (1 - 0.57 * lobe(y + 0.052, 0.09)) +
          1.18 * rail +
          0.012 * opening +
          1.93 * jamb +
          ceiling;
        light *= 1 - 0.83 * lobe(y - 1, 0.108);
        warmth = -0.43 + 0.37 * rear;
      }
      const p = 4 * (j * w + i);
      data[p] = half(light * (1 + 0.12 * warmth));
      data[p + 1] = half(light);
      data[p + 2] = half(light * (1 - 0.15 * warmth));
      data[p + 3] = half(1);
    }
  }
  const map = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  map.mapping = EquirectangularReflectionMapping;
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
