import { CylinderGeometry } from "three";
import { Assembly } from "@/engine/rendering/assembly";

const dark = "#17212d",
  graphite = "#374553",
  alloy = "#b0c3cb",
  amber = "#ff5a19";

export function trolley() {
  const kit = new Assembly();
  kit.block(graphite, [0, 0, 0], [0.24, 0.12, 2.18]);
  kit.block(alloy, [0, -0.064, 0], [0.25, 0.03, 2.12]);
  for (const s of [-1, 1]) {
    kit.block(dark, [0, 0, 1.05 * s], [0.27, 0.16, 0.09]);
    kit.block(amber, [0.14, 0, 1.05 * s], [0.015, 0.096, 0.05]);
  }
  // Keep the collar on the trolley so it doesn't stretch with the rod.
  kit.part(
    graphite,
    new CylinderGeometry(0.06, 0.04, 0.15, 8).translate(0, -0.15, 0),
  );
  kit.part(
    amber,
    new CylinderGeometry(0.045, 0.045, 0.024, 8).translate(0, -0.23, 0),
  );
  return kit.finish();
}

export function suspension() {
  // Both ends sit inside the trolley and clamp, so only the barrel is visible.
  return new CylinderGeometry(0.011, 0.011, 1, 8, 1, true);
}

export function clamp() {
  const kit = new Assembly();
  kit.block(alloy, [0, 0.735, -0.026], [0.18, 0.165, 0.14]);
  kit.block(graphite, [0, 0.856, -0.026], [0.14, 0.13, 0.15]);
  return kit.finish();
}
