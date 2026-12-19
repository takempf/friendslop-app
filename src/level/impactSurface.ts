import type { Collider } from "@dimforge/rapier3d-compat";
import type { Finish } from "./layout";

export type ImpactSurface = "steel" | "plywood" | "concrete";

// Architecture shares one rigid body per room. Keep the material on the
// individual collider, including after a room remount reuses its handle.
export const fixedSurfaces = new WeakMap<Collider, ImpactSurface>();

export function impactRef(finish: Finish = "concrete") {
  const surface =
    finish === "steel" || finish === "aluminum" || finish === "enamel"
      ? "steel"
      : finish === "court"
        ? "plywood"
        : "concrete";
  return (collider: Collider | null) => {
    if (collider) fixedSurfaces.set(collider, surface);
  };
}
