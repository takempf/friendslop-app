export type WeaponId = "falcon9" | "dragon" | "cmp150";
export interface WeaponDefinition {
  name: string;
  magazine: number;
  reserve: number;
  interval: number;
  reloadSeconds: number;
  automatic: boolean;
  /** Initial flight speed in game metres per second. */
  speed: number;
  spread: number;
  recoil: number;
  secondary: string;
  /** Local origin of the muzzle and neutral camera-space hold in metres. */
  muzzleZ: number;
  hold: [number, number, number];
}
export const WEAPONS: Record<WeaponId, WeaponDefinition> = {
  falcon9: {
    name: "FALCON 9",
    magazine: 8,
    reserve: 80,
    interval: 0.12,
    reloadSeconds: 1.15,
    automatic: false,
    speed: 180,
    spread: 0.001,
    recoil: 0.065,
    secondary: "PISTOL WHIP",
    muzzleZ: -0.14,
    hold: [0.115, -0.151, -0.292],
  },
  dragon: {
    name: "DRAGON",
    magazine: 30,
    reserve: 240,
    interval: 0.1,
    reloadSeconds: 1.8,
    automatic: true,
    speed: 260,
    spread: 0.008,
    recoil: 0.042,
    secondary: "PROXIMITY SELF-DESTRUCT",
    muzzleZ: -0.545,
    hold: [0.18, -0.224, -0.485],
  },
  cmp150: {
    name: "CMP150",
    magazine: 32,
    reserve: 256,
    interval: 0.075,
    reloadSeconds: 1.45,
    automatic: true,
    speed: 205,
    spread: 0.012,
    recoil: 0.027,
    secondary: "FOLLOW LOCK-ON",
    muzzleZ: -0.315,
    hold: [0.155, -0.195, -0.409],
  },
};

export interface WeaponState {
  ammo: number;
  reserve: number;
  nextShot: number;
  firing: boolean;
  reloadUntil: number;
  secondary: boolean;
  recoil: number;
  recoilVelocity: number;
  shots: number;
}
export function freshWeapon(id: WeaponId): WeaponState {
  return {
    ammo: WEAPONS[id].magazine,
    reserve: WEAPONS[id].reserve,
    nextShot: 0,
    firing: false,
    reloadUntil: 0,
    secondary: false,
    recoil: 0,
    recoilVelocity: 0,
    shots: 0,
  };
}
export function reloadWeapon(state: WeaponState, id: WeaponId, now: number) {
  if (
    !state.reloadUntil &&
    state.ammo < WEAPONS[id].magazine &&
    state.reserve > 0
  )
    state.reloadUntil = now + WEAPONS[id].reloadSeconds;
}

// A critically damped spring reaches peak deflection in one 60 Hz tick.
const springRate = 60;

/** Preserve fractional fire intervals across steps. Times are simulation seconds. */
export function advanceWeapon(
  state: WeaponState,
  id: WeaponId,
  now: number,
  delta: number,
  firing: boolean,
  pressed: boolean,
): 0 | 1 {
  const weapon = WEAPONS[id];
  if (delta > 0) {
    const decay = Math.exp(-springRate * delta);
    const step = (state.recoilVelocity + springRate * state.recoil) * delta;
    state.recoil = (state.recoil + step) * decay;
    state.recoilVelocity = (state.recoilVelocity - springRate * step) * decay;
  }
  if (state.reloadUntil) {
    if (now + 1e-8 < state.reloadUntil) return 0;
    const transfer = Math.min(weapon.magazine - state.ammo, state.reserve);
    state.ammo += transfer;
    state.reserve -= transfer;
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
  // (the CMP150 needs 4.5 ticks), but never replay skipped time in one tick.
  if (now - state.nextShot >= weapon.interval) state.nextShot = now;
  state.nextShot += weapon.interval;
  state.ammo--;
  state.shots++;
  // Firing changes velocity only. The round leaves at the current barrel
  // angle, including any residual climb from earlier rounds in a burst.
  state.recoilVelocity += weapon.recoil * springRate * Math.E;
  return 1;
}
