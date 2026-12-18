import { Assembly } from "./assembly";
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
  return kit.finish();
}

export function suspension() {
  const kit = new Assembly();
  kit.block(dark, [0, 0, 0], [0.065, 1, 0.065]);
  kit.block(alloy, [0.034, 0, 0], [0.02, 1, 0.049]);
  kit.block(graphite, [0, 0.41, 0], [0.14, 0.28, 0.14]);
  kit.block(amber, [0, 0.294, 0], [0.148, 0.034, 0.148]);
  kit.block(dark, [0, 0.518, 0], [0.34, 0.075, 0.29]);
  return kit.finish();
}

export function clamp() {
  const kit = new Assembly();
  kit.block(alloy, [0, 0.735, -0.026], [0.18, 0.165, 0.14]);
  kit.block(graphite, [0, 0.856, -0.026], [0.8, 0.13, 0.2]);
  kit.block(dark, [0, 0.856, 0.079], [0.72, 0.096, 0.02]);
  for (const s of [-1, 1])
    kit.block(alloy, [s * 0.36, 0.856, -0.026], [0.045, 0.14, 0.21]);
  return kit.finish();
}
