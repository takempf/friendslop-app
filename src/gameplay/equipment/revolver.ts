import type { WeaponDefinition, WeaponState } from "./weapons";

export const CHAMBERS = 6;
// Seconds from the start of each phase. Contact, transfer and recovery
// all land on simulation ticks, including after successive single loads.
export const SWING = {
  open: 36 / 60,
  eject: 27 / 60,
  insert: 24 / 60,
  seat: 19 / 60,
  loader: 57 / 60,
  release: 35 / 60,
  close: 23 / 60,
  latch: 14 / 60,
} as const;
type Phase = "ready" | "open" | "single" | "loader" | "close";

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
  previous: Phase = "ready";
  phase: Phase = "ready";
  since = 0;
  reloadAt = 0;
  seated = false;
  ejected = 0;
  cue?: "eject" | "single" | "clip" | "shut";
  private stop = false;

  private enter(phase: Phase, time: number) {
    this.previous = this.phase;
    this.phase = phase;
    this.since = time;
    this.seated = false;
  }

  reload(state: WeaponState, now: number) {
    if (state.reloadUntil || state.ammo === CHAMBERS) return;
    this.stop = false;
    this.reloadAt = now;
    this.enter("open", now);
    state.reloadUntil =
      now +
      SWING.open +
      SWING.close +
      (state.ammo ? (CHAMBERS - state.ammo) * SWING.insert : SWING.loader);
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
    if (
      press &&
      state.ammo &&
      (this.phase === "open" || this.phase === "single")
    ) {
      this.stop = true;
      state.reloadUntil =
        this.since +
        (this.phase === "open" ? SWING.open : SWING.insert) +
        SWING.close;
    }
    for (;;) {
      const age = time - this.since;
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
          if (this.spent && age >= SWING.eject) {
            this.ejected = this.spent;
            this.spent = 0;
            this.cue = "eject";
          }
          if (age < SWING.open) return 0;
          this.enter(
            this.stop ? "close" : state.ammo ? "single" : "loader",
            this.since + SWING.open,
          );
          break;
        case "loader":
        case "single": {
          const all = this.phase === "loader";
          const duration = all ? SWING.loader : SWING.insert;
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
          if (age < SWING.close) return 0;
          state.reloadUntil = 0;
          this.enter("ready", this.since + SWING.close);
      }
    }
  }
}
