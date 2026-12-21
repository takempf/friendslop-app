import { Group, MathUtils, RectAreaLight } from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { rooms } from "@/world/summit/layout";

RectAreaLightUniformsLib.init();

// Interleave banks down each wing so nearby panels don't compete for
// the same light. All banks retain baked spill.
const lab = rooms.find((room) => room.zone === "lab")!.diffusers;
const banks = rooms
  .filter((room) => room.zone !== "lab")
  .flatMap((room) => room.diffusers)
  .sort((a, b) => b.center[2] - a.center[2])
  .concat(lab);
const slots = 6;
export function createPanelLights() {
  const group = new Group();
  const lights = Array.from({ length: slots }, (_, i) => {
    const lamp = new RectAreaLight(0xf8fbff);
    lamp.rotation.x = -Math.PI / 2;
    group.add(lamp);
    return {
      lamp,
      options: banks.filter((_, j) => j % slots === i),
    };
  });
  function update(x: number, z: number) {
    for (const { lamp, options } of lights) {
      let active = options[0],
        distance = Infinity,
        next = Infinity;
      for (const bank of options) {
        const d = Math.hypot(z - bank.center[2], x - bank.center[0]);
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
