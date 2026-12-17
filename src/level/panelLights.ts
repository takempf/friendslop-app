import { Group, MathUtils, RectAreaLight } from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { rooms } from "./layout";

RectAreaLightUniformsLib.init();

// The building runs along Z. Interleave the fields so consecutive rows
// have independent lights. This keeps the shader at six area lights even
// when the full 72 m gallery is in view. All banks retain baked spill.
const banks = rooms
  .flatMap((room) => room.diffusers)
  .sort((a, b) => b.center[2] - a.center[2]);
const slots = 6;
export function createPanelLights() {
  const group = new Group();
  const lights = Array.from({ length: slots }, (_, i) => {
    const lamp = new RectAreaLight(0xf8fbff);
    lamp.rotation.x = -Math.PI / 2;
    group.add(lamp);
    return { lamp, options: banks.filter((_, j) => j % slots === i) };
  });
  function update(z: number) {
    for (const { lamp, options } of lights) {
      let active = options[0],
        distance = Infinity,
        next = Infinity;
      for (const bank of options) {
        const d = Math.abs(z - bank.center[2]);
        if (d < distance) {
          next = distance;
          distance = d;
          active = bank;
        } else next = Math.min(next, d);
      }
      lamp.position.fromArray(active.center);
      lamp.width = active.size[0];
      lamp.height = active.size[2];
      // Fade to zero at the handoff, never move a lit source through a gap.
      lamp.intensity = 1.15 * MathUtils.smoothstep(next - distance, 0, 7);
    }
  }
  return { group, update };
}
