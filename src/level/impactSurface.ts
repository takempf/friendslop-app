import type { Collider, RigidBody } from "@dimforge/rapier3d-compat";
import type { Finish } from "./layout";

const surfaces = ["steel", "plywood", "concrete", "glass", "soft"] as const;
export type ImpactSurface = (typeof surfaces)[number];

export function isImpactSurface(value: unknown): value is ImpactSurface {
  return surfaces.some((surface) => surface === value);
}

// The same steel can sound quite different on a loose gun or a hollow drum.
export type BodyMaterial = ImpactSurface | "gun" | "drum" | "player" | "ball";

// React Three Rapier reapplies all body options when userData changes by
// reference. Keep these tags stable so a render can't pin loose gear to the rack.
export const impactTags = {
  gun: { material: "gun" },
  ball: { material: "ball" },
  player: { material: "player" },
  rim: { basketballSurface: "rim" },
  backboard: { basketballSurface: "backboard" },
} as const;

export function bodyMaterial(body: RigidBody | null): BodyMaterial | undefined {
  const data = body?.userData as
    { material?: BodyMaterial; surface?: ImpactSurface } | undefined;
  return data?.material ?? data?.surface;
}

// Architecture shares one rigid body per room. Keep the material on the
// individual collider, including after a room remount reuses its handle.
export const fixedSurfaces = new WeakMap<Collider, ImpactSurface>();

const finishes: Partial<Record<Finish, ImpactSurface>> = {
  steel: "steel",
  aluminum: "steel",
  enamel: "steel",
  glass: "glass",
  court: "plywood",
  rubber: "soft",
  weave: "soft",
};

export function impactRef(finish: Finish = "concrete") {
  const surface = finishes[finish] ?? "concrete";
  return (collider: Collider | null) => {
    if (collider) fixedSurfaces.set(collider, surface);
  };
}
