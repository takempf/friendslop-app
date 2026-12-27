import type { WeaponDefinition, WeaponState } from "./weapons";

export const CYCLE_SECONDS = 0.9;
export const CLOSE_SECONDS = 0.4;
export const OPEN_SECONDS = CYCLE_SECONDS - CLOSE_SECONDS;
// Seconds from an open action. One replicated start time drives the
// cartridge stack, the two bolt strokes, the held pose and the audio.
export const CLIP_RELOAD = {
  approach: 0.2,
  aligned: 0.8,
  push: 0.98,
  seated: 1.1,
  clear: 1.55,
  ram: 1.575,
  forward: 1.7,
  turn: 1.9,
  shut: 2,
  ready: 2.2,
} as const;
const clipCues = [
  [CLIP_RELOAD.aligned, "align"],
  [CLIP_RELOAD.seated, "clip"],
  [CLIP_RELOAD.forward, "reset"],
  [CLIP_RELOAD.shut, "shut"],
] as const;
export const SINGLE_SECONDS = 0.4;
export const SEAT_FRACTION = 0.72;

type Phase =
  "ready" | "extract" | "lift" | "open" | "clip" | "single" | "close";
export type BoltCue = "eject" | "single" | (typeof clipCues)[number][1];

/** One fixed-step clock drives the animation, ammunition transfers and cues.
 * Only the current phase and its start time are needed by spectators. */
export class BoltAction {
  phase: Phase = "ready";
  since = 0;
  reloadAt = 0;
  cue?: BoltCue;
  private clipStep = 0;
  private seated = false;
  private stop = false;

  private enter(phase: Phase, time: number) {
    this.phase = phase;
    this.since = time;
    this.seated = false;
    this.clipStep = 0;
  }

  // A transfer discards loose rounds. Finish a spent shot once, or close
  // over the rounds already seated before the rifle changed hands.
  resume(state: WeaponState, phase: unknown, now: number, age = Infinity) {
    if (phase === "extract" && age <= OPEN_SECONDS)
      this.enter("extract", now - age);
    else if (!state.ammo) this.enter("open", now);
    else if (phase === "close" || phase === "extract") {
      const closing = phase === "close" ? age : age - OPEN_SECONDS;
      if (closing < CLOSE_SECONDS) this.enter("close", now - closing);
    } else if (phase && phase !== "ready") this.enter("close", now);
  }

  reload(state: WeaponState, def: WeaponDefinition, now: number) {
    const count = def.magazine - state.ammo;
    if (count <= 0 || state.reloadUntil) return;
    this.stop = false;
    this.reloadAt = now;
    if (this.phase === "ready") this.enter("lift", now);
    // An early request uses the open part of the current shot. A request
    // after the return stroke has begun waits for it to finish.
    const start =
      this.phase === "open"
        ? now
        : this.since +
          OPEN_SECONDS +
          (this.phase === "close" ? CLOSE_SECONDS : 0);
    state.reloadUntil =
      start +
      (count === def.magazine
        ? CLIP_RELOAD.ready
        : count * SINGLE_SECONDS + CLOSE_SECONDS);
  }

  advance(
    state: WeaponState,
    def: WeaponDefinition,
    now: number,
    press: boolean,
  ): 0 | 1 {
    this.cue = undefined;
    const time = now + 1e-8;
    if (press && !state.ammo && !state.reloadUntil)
      this.reload(state, def, now);
    if (press && this.phase === "single") {
      this.stop = true;
      state.reloadUntil = this.since + SINGLE_SECONDS + CLOSE_SECONDS;
    }
    // Carry deadlines across ticks, including a tick that crosses a seat.
    for (;;) {
      const age = time - this.since;
      switch (this.phase) {
        case "ready":
          if (!press || !state.ammo || time < state.nextShot) return 0;
          state.ammo--;
          state.shots++;
          state.lastShot = now;
          state.nextShot = now + def.interval;
          this.enter("extract", now);
          return 1;
        case "extract":
        case "lift":
          if (age < OPEN_SECONDS) return 0;
          if (this.phase === "extract") this.cue = "eject";
          this.enter("open", this.since + OPEN_SECONDS);
          break;
        case "open":
          if (state.reloadUntil) {
            this.enter(
              state.ammo ? "single" : "clip",
              Math.max(this.since, this.reloadAt),
            );
          } else if (state.ammo) this.enter("close", this.since);
          else return 0;
          break;
        case "clip": {
          // Consume skipped beats exactly once. A late tick must still seat
          // the rounds before the handle goes down.
          while (
            this.clipStep < clipCues.length &&
            age >= clipCues[this.clipStep][0]
          ) {
            this.cue = clipCues[this.clipStep++][1];
            if (this.cue === "clip") state.ammo = def.magazine;
          }
          if (age < CLIP_RELOAD.ready) return 0;
          state.reloadUntil = 0;
          this.enter("ready", this.since + CLIP_RELOAD.ready);
          break;
        }
        case "single": {
          if (!this.seated && age >= SINGLE_SECONDS * SEAT_FRACTION) {
            state.ammo++;
            this.seated = true;
            this.cue = this.phase;
          }
          if (age < SINGLE_SECONDS) return 0;
          const more = !this.stop && state.ammo < def.magazine;
          this.enter(more ? "single" : "close", this.since + SINGLE_SECONDS);
          break;
        }
        case "close":
          if (age < CLOSE_SECONDS) return 0;
          this.cue = "shut";
          if (state.reloadUntil > time) {
            this.enter("lift", this.since + CLOSE_SECONDS);
          } else {
            state.reloadUntil = 0;
            this.enter("ready", this.since + CLOSE_SECONDS);
          }
          break;
      }
    }
  }
}
