import { CHAMBERS, Revolver, reloadDuration } from "./revolver";
import type { Handling } from "@/gameplay/equipment/HeldAim";
import { BoltAction, CYCLE_SECONDS, CLIP_RELOAD } from "./boltAction";

export type WeaponId = "falcon9" | "dragon" | "cmp150" | "b36" | "kestrel";
export function isWeapon(value: unknown): value is WeaponId {
  return typeof value === "string" && Object.hasOwn(WEAPONS, value);
}
export interface WeaponDefinition extends Handling {
  name: string;
  magazine: number;
  interval: number;
  reloadSeconds: number;
  automatic: boolean;
  /** Radius of the settled shot cone at one metre from the muzzle. */
  restSpread: number;
  /** Initial flight speed in game metres per second. */
  speed: number;
  /** Effective angular impulse at the grip, before accounting for inertia. */
  impulse: number;
  /** Optional fraction of standard arm reserve spent at launch. */
  staminaCost?: number;
  /** Time to catch the wrist after a rested shot, in seconds. */
  recoverySeconds?: number;
  impactImpulse?: number;
  secondary: string;
  /** Local origin of the muzzle and neutral camera-space hold in metres. */
  muzzleZ: number;
  boreY?: number;
  /** Physical display length when it differs from the tuned inertia length. */
  modelLength?: number;
  hold: [number, number, number];
  /** Handgun cant in degrees, measured about the bore. */
  cant?: number;
}
export const WEAPONS: Record<WeaponId, WeaponDefinition> = {
  falcon9: {
    name: "Raven",
    magazine: 8,
    interval: 0.12,
    reloadSeconds: 1.15,
    automatic: false,
    restSpread: 0.0035,
    speed: 180,
    massKg: 0.82,
    lengthM: 0.21,
    impulse: 1.82,
    secondary: "PISTOL WHIP",
    muzzleZ: -0.14,
    cant: 0,
    hold: [0.147, -0.164, -0.398],
  },
  dragon: {
    name: "Dragon",
    magazine: 30,
    interval: 0.1,
    reloadSeconds: 1.25,
    automatic: true,
    restSpread: 0.007,
    speed: 260,
    massKg: 3.6,
    lengthM: 0.86,
    impulse: 8.1,
    secondary: "PROXIMITY SELF-DESTRUCT",
    muzzleZ: -0.545,
    hold: [0.18, -0.224, -0.485],
  },
  cmp150: {
    name: "Machine Pistol",
    magazine: 32,
    interval: 0.075,
    reloadSeconds: 1.45,
    automatic: true,
    restSpread: 0.007,
    speed: 205,
    massKg: 2.1,
    lengthM: 0.51,
    impulse: 1.84,
    secondary: "FOLLOW LOCK-ON",
    muzzleZ: -0.315,
    hold: [0.155, -0.195, -0.409],
  },
  kestrel: {
    name: "Kestrel",
    magazine: CHAMBERS,
    interval: 0.35,
    reloadSeconds: reloadDuration(0, CHAMBERS),
    automatic: false,
    restSpread: 0.0024,
    speed: 295,
    massKg: 1.23,
    lengthM: 0.261,
    trackingDelayScale: 2,
    impulse: 4.9,
    staminaCost: 0.33,
    recoverySeconds: 0.47,
    impactImpulse: 10.6,
    secondary: "",
    muzzleZ: -0.198,
    boreY: 0.01805,
    modelLength: 0.27883,
    cant: -5,
    hold: [0.142, -0.137, -0.323],
  },
  b36: {
    name: "Drahov B-36",
    magazine: 5,
    interval: CYCLE_SECONDS,
    reloadSeconds: CLIP_RELOAD.ready,
    automatic: false,
    restSpread: 0.0035,
    speed: 365,
    massKg: 3.8,
    lengthM: 1.16,
    trackingDelayScale: 2,
    impulse: 15.8,
    impactImpulse: 24.2,
    secondary: "",
    muzzleZ: -0.7975,
    hold: [0.12, -0.174, -0.325],
  },
};

/** Linear impulse delivered to a struck prop or target, in N·s. */
export function shotImpulse(weapon: WeaponId) {
  return WEAPONS[weapon].impactImpulse ?? 4 + WEAPONS[weapon].impulse;
}

// Use the game's delivered impulse and flight speed as an energy estimate.
// Map the pistol-to-rifle range onto visible differences even at distance.
function impactEnergy(weapon: WeaponId) {
  return 0.5 * shotImpulse(weapon) * WEAPONS[weapon].speed;
}

export function stoneImpact(weapon: WeaponId) {
  const low = impactEnergy("falcon9");
  const high = impactEnergy("dragon");
  const fraction = (impactEnergy(weapon) - low) / (high - low);
  // Let a heavy hit widen the fracture without growing the debris pool.
  const strength = Math.min(1.4, Math.sqrt(Math.max(0, fraction)));
  return {
    chunks: 2 + Math.round(4 * Math.min(1, strength)),
    diameter: 0.7 + strength,
    kick: 0.75 + 0.6 * strength,
    fracture: 0.75 + 0.5 * strength,
  };
}

export interface WeaponState {
  bolt?: BoltAction;
  revolver?: Revolver;
  /** Rounds currently loaded. All firearms have unlimited spare ammunition. */
  ammo: number;
  nextShot: number;
  firing: boolean;
  reloadUntil: number;
  secondary: boolean;
  lastShot: number;
  shots: number;
}
export function freshWeapon(id: WeaponId): WeaponState {
  return {
    revolver: id === "kestrel" ? new Revolver() : undefined,
    bolt: id === "b36" ? new BoltAction() : undefined,
    ammo: WEAPONS[id].magazine,
    nextShot: 0,
    firing: false,
    reloadUntil: 0,
    secondary: false,
    lastShot: -Infinity,
    shots: 0,
  };
}
export function reloadWeapon(state: WeaponState, id: WeaponId, now: number) {
  if (state.revolver) return state.revolver.reload(state, now);
  if (state.bolt) return state.bolt.reload(state, WEAPONS[id], now);
  if (!state.reloadUntil && state.ammo < WEAPONS[id].magazine)
    state.reloadUntil = now + WEAPONS[id].reloadSeconds;
}

/** Preserve fractional fire intervals across steps. Times are simulation seconds. */
export function advanceWeapon(
  state: WeaponState,
  id: WeaponId,
  now: number,
  firing: boolean,
  pressed: boolean,
  stamina = 1,
  armStrength = 1,
): 0 | 1 {
  const weapon = WEAPONS[id];
  if (state.revolver)
    return state.revolver.advance(
      state,
      weapon,
      now,
      firing && pressed,
      stamina,
      armStrength,
    );
  if (state.bolt)
    return state.bolt.advance(state, weapon, now, firing && pressed);
  if (state.reloadUntil) {
    if (now + 1e-8 < state.reloadUntil) return 0;
    state.ammo = weapon.magazine;
    state.reloadUntil = 0;
    // A held trigger cannot accumulate shots while the magazine is out.
    state.nextShot = Math.max(state.nextShot, now);
  }
  if (!firing || (!weapon.automatic && !pressed)) {
    state.firing = false;
    return 0;
  }
  // A trigger already held when a countdown ends starts a new burst.
  if (pressed || !state.firing) state.nextShot = Math.max(state.nextShot, now);
  state.firing = true;
  if (!state.ammo) {
    reloadWeapon(state, id, now);
    return 0;
  }
  if (now + 1e-8 < state.nextShot) return 0;
  // Rapier delivers catch-up ticks individually. Carry fractional intervals
  // (the machine pistol needs 4.5 ticks), but never replay skipped time in one tick.
  if (now - state.nextShot >= weapon.interval) state.nextShot = now;
  state.nextShot += weapon.interval;
  state.ammo--;
  state.shots++;
  state.lastShot = now;
  return 1;
}
