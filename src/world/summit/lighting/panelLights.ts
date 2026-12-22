import { Group, MathUtils, RectAreaLight } from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { rooms } from "@/world/summit/layout";
import { createRoomLights, type RoomLights } from "./roomLights";

RectAreaLightUniformsLib.init();

// Interleave banks down each wing so nearby panels don't compete for
// the same light. All banks retain baked spill.
const banks = rooms
  .flatMap(({ zone, diffusers }) =>
    diffusers.map((bank) => ({ ...bank, zone })),
  )
  .sort(
    (a, b) =>
      Number(a.zone === "lab") - Number(b.zone === "lab") ||
      (a.zone === "lab" ? 0 : b.center[2] - a.center[2]),
  );
const slots = 6;
export function createPanelLights(lighting: RoomLights = createRoomLights()) {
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
        // The player can be directly under the range light but more than
        // 50 m from its centre. Measure to the nearest point on the face.
        const d = Math.hypot(
          Math.max(0, Math.abs(x - bank.center[0]) - bank.size[0] / 2),
          Math.max(0, Math.abs(z - bank.center[2]) - bank.size[2] / 2),
        );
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
      const light = lighting[active.zone];
      lamp.color.copy(light.diffuser);
      lamp.intensity = light.settings.on
        ? 1.15 * MathUtils.smoothstep(next - distance, 0, 7)
        : 0;
    }
  }
  return { group, update };
}
