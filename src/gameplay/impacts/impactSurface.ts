import type { Collider, RigidBody } from "@dimforge/rapier3d-compat";
import type { Finish } from "@/world/summit/layout";

const surfaces = [
  "steel",
  "plywood",
  "concrete",
  "stone",
  "obsidian",
  "glass",
  "soft",
] as const;
export type ImpactSurface = (typeof surfaces)[number];

export function isImpactSurface(value: unknown): value is ImpactSurface {
  return surfaces.some((surface) => surface === value);
}

export function isStone(surface: ImpactSurface) {
  return (
    surface === "concrete" || surface === "stone" || surface === "obsidian"
  );
}

// Peers and replays must choose the same variation for a given strike.
export function impactSeed(id: string) {
  let seed = 0;
  for (let i = 0; i < id.length; i++)
    seed = Math.imul(seed, 31) + id.charCodeAt(i);
  return seed & 0xffff;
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

const finishes: Record<Finish, ImpactSurface> = {
  plywood: "plywood",
  stone: "stone",
  concrete: "concrete",
  obsidian: "obsidian",
  tile: "concrete",
  deck: "concrete",
  lab: "concrete",
  steel: "steel",
  graphite: "steel",
  aluminum: "steel",
  enamel: "steel",
  orange: "steel",
  green: "steel",
  blue: "steel",
  warm: "glass",
  cool: "glass",
  glass: "glass",
  court: "plywood",
  rubber: "soft",
  weave: "soft",
};

export function impactSurface(finish: Finish): ImpactSurface {
  return finishes[finish];
}

export function impactRef(finish: Finish = "concrete") {
  const surface = impactSurface(finish);
  return (collider: Collider | null) => {
    if (collider) fixedSurfaces.set(collider, surface);
  };
}
