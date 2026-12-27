import { PHYSICS_STEP as tick } from "@/engine/physics/frameOrder";
import type { WeaponDefinition, WeaponState } from "./weapons";

export const CHAMBERS = 6;
// Phase-local seconds authored on the simulation grid. The hand, mechanical
// parts, sound contacts and ammunition transfers all use these marks.
export const SWING = {
  // Drop and pop open
  wrist: 2 * tick,
  drop: 14 * tick,
  lowered: 16 * tick,
  wind: 21 * tick,
  swing: 24 * tick,
  throw: 27 * tick,
  pop: 30 * tick,
  rebound: 31 * tick,
  open: 38 * tick,

  // Extraction
  dip: 5 * tick,
  punch: 10 * tick,
  eject: 14 * tick,
  spring: 20 * tick,
  extraction: 26 * tick,

  // One loose round
  reach: 8 * tick,
  line: 15 * tick,
  push: 19 * tick,
  seat: 24 * tick,
  index: 27 * tick,
  detent: 33 * tick,
  insert: 36 * tick,

  // Speedloader
  present: 13 * tick,
  aligned: 25 * tick,
  drive: 31 * tick,
  home: 37 * tick,
  twist: 42 * tick,
  release: 48 * tick,
  pull: 53 * tick,
  clear: 61 * tick,
  loader: 74 * tick,

  // Close
  gather: 7 * tick,
  swingIn: 10 * tick,
  snap: 13 * tick,
  latch: 15 * tick,
  jolt: 16 * tick,
  close: 22 * tick,

  // Spin
  flick: 6 * tick,
  launch: 9 * tick,
  clicks: [11 * tick, 15 * tick, 20 * tick, 26 * tick, 34 * tick, 44 * tick],
  spin: 48 * tick,

  // Lift
  follow: 3 * tick,
  raise: 16 * tick,
} as const;

export function reloadDuration(ammo: number, spent: number) {
  return (
    SWING.open +
    (spent ? SWING.extraction : 0) +
    (ammo ? (CHAMBERS - ammo) * SWING.insert : SWING.loader) +
    SWING.close +
    SWING.spin +
    SWING.raise
  );
}

export const phaseSeconds = {
  ready: 0,
  open: SWING.open,
  eject: SWING.extraction,
  loader: SWING.loader,
  single: SWING.insert,
  close: SWING.close,
  spin: SWING.spin,
  brake: SWING.raise,
  raise: SWING.raise,
} as const;
type Phase = keyof typeof phaseSeconds;

export type RevolverCue = "pop" | "eject" | "single" | "clip" | "shut" | "spin";

// Finish an already moving drum during the lift. Preserve the angular
// velocity at the press and land on exactly the same detent.
export function brakeTime(start: number, age: number) {
  const u = Math.min(1, Math.max(0, age / SWING.raise));
  return (
    start + age * (1 - u) * (1 - u) + (SWING.spin - start) * u * u * (3 - 2 * u)
  );
}

export function chamberIndex(value: unknown) {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < CHAMBERS
    ? value
    : 0;
}
export function roundCount(value: unknown, limit: number = CHAMBERS) {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.max(0, Math.min(limit, value))
    : 0;
}

// Snapshot the arm at ignition. Neither a later trigger press nor stamina
// refilling between ticks should change the shape of an arc in flight.
export interface WristStroke {
  start: number;
  shot: number;
  duration: number;
  tremorScale: number;
}

// Live chambers run clockwise from the next shot. Spent cases run backwards
// from it. Any gap between those two runs is empty, even after a transfer.
export class Revolver {
  head = 0;
  // A recovery spans at most two intervals. Keep the previous arc alive
  // through ignition so a fast follow-up leaves the still-raised bore.
  previousStroke?: WristStroke;
  stroke?: WristStroke;
  spent = 0;
  spinStart = 0;
  private click = 0;
  phase: Phase = "ready";
  since = 0;
  reloadAt = 0;
  seated = false;
  ejected = 0;
  cue?: RevolverCue;
  private stop = false;

  private enter(phase: Phase, time: number) {
    this.phase = phase;
    this.since = time;
    this.seated = false;
  }

  reload(state: WeaponState, now: number) {
    if (state.reloadUntil || state.ammo === CHAMBERS) return;
    this.stop = false;
    this.click = 0;
    this.reloadAt = now;
    this.enter("open", now);
    state.reloadUntil = now + reloadDuration(state.ammo, this.spent);
  }

  advance(
    state: WeaponState,
    def: WeaponDefinition,
    now: number,
    press: boolean,
    stamina: number,
    armStrength: number,
  ): 0 | 1 {
    this.cue = undefined;
    this.ejected = 0;
    const time = now + 1e-8;
    if (press && !state.ammo && !state.reloadUntil) this.reload(state, now);
    else if (
      press &&
      state.reloadUntil &&
      !this.stop &&
      time < state.reloadUntil &&
      // Impatient presses on an empty gun must never close it unloaded.
      (state.ammo || (this.phase !== "open" && this.phase !== "eject"))
    ) {
      this.stop = true;
      // Finish the stroke already in hand. Don't begin another one.
      switch (this.phase) {
        case "open":
        case "eject":
        case "single":
        case "loader":
          state.reloadUntil =
            this.since + phaseSeconds[this.phase] + SWING.close + SWING.raise;
          break;
        case "close":
          state.reloadUntil = this.since + SWING.close + SWING.raise;
          break;
        case "spin":
          if (this.since + SWING.spin > time) {
            this.spinStart = this.since;
            this.enter("brake", now);
            state.reloadUntil = now + SWING.raise;
          }
          break;
      }
    }
    for (;;) {
      const age = time - this.since;
      const duration = phaseSeconds[this.phase];
      switch (this.phase) {
        case "ready": {
          if (!press || !state.ammo || time < state.nextShot) return 0;
          state.ammo--;
          this.spent++;
          this.head = (this.head + 1) % CHAMBERS;
          state.shots++;
          const fatigue = 1 - stamina;
          this.previousStroke = this.stroke;
          this.stroke = {
            start: now,
            shot: state.shots,
            duration: Math.min(
              2 * def.interval,
              (def.recoverySeconds ?? def.interval) * (1 + 0.24 * fatigue),
            ),
            tremorScale: Math.min(
              3,
              (1 + 1.65 * fatigue) / Math.sqrt(Math.max(0.25, armStrength)),
            ),
          };
          state.lastShot = now;
          state.nextShot = now + def.interval;
          return 1;
        }
        case "open":
          if (!this.seated && age >= SWING.pop) {
            this.seated = true;
            this.cue = "pop";
          }
          if (age < duration) return 0;
          this.enter(
            this.stop
              ? "close"
              : this.spent
                ? "eject"
                : state.ammo
                  ? "single"
                  : "loader",
            this.since + duration,
          );
          break;
        case "eject":
          if (this.spent && age >= SWING.eject) {
            this.ejected = this.spent;
            this.spent = 0;
            this.cue = "eject";
          }
          if (age < duration) return 0;
          this.enter(
            this.stop ? "close" : state.ammo ? "single" : "loader",
            this.since + duration,
          );
          break;
        case "loader":
        case "single": {
          const all = this.phase === "loader";
          if (!this.seated && age >= (all ? SWING.release : SWING.seat)) {
            state.ammo = all ? CHAMBERS : state.ammo + 1;
            this.seated = true;
            this.cue = all ? "clip" : "single";
          }
          if (age < duration) return 0;
          this.enter(
            this.stop || state.ammo === CHAMBERS ? "close" : "single",
            this.since + duration,
          );
          break;
        }
        case "close":
          if (!this.seated && age >= SWING.latch) {
            this.cue = "shut";
            this.seated = true;
          }
          if (age < duration) return 0;
          this.enter(this.stop ? "raise" : "spin", this.since + duration);
          break;
        case "spin":
          while (this.click < CHAMBERS && age >= SWING.clicks[this.click]) {
            this.click++;
            this.cue = "spin";
          }
          if (age < duration) return 0;
          this.enter("raise", this.since + duration);
          break;
        case "brake":
        case "raise":
          if (age < duration) return 0;
          state.reloadUntil = 0;
          this.enter("ready", this.since + duration);
      }
    }
  }
}
