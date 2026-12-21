import { gameConfig } from "@/config";
const density = { off: 0, low: 0.3, medium: 0.65, high: 1 };
export function cosmeticCount(count: number) {
  return Math.round(count * density[gameConfig.effects]);
}
