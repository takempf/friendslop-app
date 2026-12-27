import type { RevolverCue } from "@/gameplay/equipment/revolver";
import type { BoltCue } from "@/gameplay/equipment/boltAction";
import { isStone, type ImpactSurface } from "@/gameplay/impacts/impactSurface";
import type { Bump } from "./CollisionSounds";
import type { HandlingSound } from "./handling";
import { RangeSounds } from "./RangeSounds";
import {
  RoomAcoustics,
  type AcousticEffect,
  type Position,
} from "./RoomAcoustics";

// Synthesized attacks calibrated against the sample bank's 80 ms levels.
const weaponVolume = {
  pistol: 0.52,
  rifle: 0.55,
  smg: 0.42,
};

import { tone, noise } from "./synthesis";

/** Shared output graph and spatial sound bank. Device and peer routing live in AudioManager. */
export class SoundEffects {
  protected ctx: AudioContext | null = null;
  protected rangeSounds?: RangeSounds;
  private nextBlast = 0;

  protected acoustics?: RoomAcoustics;
  protected dryGain: GainNode | null = null;

  protected analyserOut: AnalyserNode | null = null;
  /**
   * Play the court recording, with synthesis for other surfaces or a missing bank.
   * @param position  World-space [x, y, z] of the ball at impact
   * @param surface   Surface material hit
   * @param impactSpeed  Ball speed (m/s) at moment of collision
   */
  public playBounceSound(
    position: [number, number, number],
    surface: "floor" | "wall" | "backboard" | "rim" | "window",
    impactSpeed: number,
  ) {
    if (!this.ctx || !this.analyserOut || !(impactSpeed > 0)) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const intensity = Math.pow(Math.min(impactSpeed / 12, 1), 1.5);
    if (intensity < 0.02) return;

    // Keep dribbles audible as the level tapers toward the hard-hit limit.
    const strength = (3 * intensity) / (1 + 2 * intensity);

    // Subtle pitch changes keep repeated dribbles from sounding identical.
    const jitter = Math.random() - 0.5;
    if (
      (surface === "floor" || surface === "rim" || surface === "backboard") &&
      this.rangeSounds?.play(surface, position, {
        rate: 1 + jitter * 0.07,
        intensity: strength,
      })
    )
      return;
    const pitchJitter = 1 + jitter * 0.16;

    const bounceGain = this.effectInput(
      position,
      undefined,
      surface === "rim" || surface === "window" ? 1800 : 800,
    );

    // --- Surface-specific synthesis ----------------------------------------

    if (surface === "floor") {
      // Hardwood floor: warm bassy thump + sub-bass + rubber slap attack
      const vol = strength * 0.27;
      // Main thump: low sine with quick pitch sweep down (rubber compression)
      const thumpFreq = (95 + intensity * 25) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        thumpFreq * 2.2,
        thumpFreq,
        0.012,
        0.28 + intensity * 0.1,
        vol * 0.85,
        bounceGain,
      );
      // Sub-bass body resonance
      tone(
        ctx,
        now,
        "triangle",
        52 * pitchJitter,
        42 * pitchJitter,
        0.0,
        0.14,
        vol * 0.5,
        bounceGain,
      );
      // Rubber contact attack (high-passed slap)
      noise(
        ctx,
        now,
        380 + intensity * 120,
        2.2,
        0.065 + intensity * 0.025,
        vol * 0.45,
        bounceGain,
      );
    } else if (surface === "wall") {
      // Concrete/drywall: dead, dull thud with minimal bounce character
      const vol = strength * 0.37;
      const thumpFreq = (68 + intensity * 18) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        thumpFreq * 1.8,
        thumpFreq,
        0.01,
        0.14 + intensity * 0.05,
        vol * 0.7,
        bounceGain,
      );
      // Heavy low-pass on noise for dull contact sound
      noise(ctx, now, 220 + intensity * 60, 3.5, 0.04, vol * 0.3, bounceGain);
    } else if (surface === "backboard") {
      // Glass/fiberglass: hollow thud, slightly bright
      const vol = strength * 0.3;
      const thumpFreq = (110 + intensity * 30) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        thumpFreq * 2.0,
        thumpFreq,
        0.01,
        0.32 + intensity * 0.14,
        vol * 0.75,
        bounceGain,
      );
      // Hollow sub component
      tone(
        ctx,
        now,
        "triangle",
        62 * pitchJitter,
        48 * pitchJitter,
        0.0,
        0.22,
        vol * 0.4,
        bounceGain,
      );
      // Bright contact attack (glass character)
      noise(ctx, now, 850 + intensity * 250, 2.0, 0.09, vol * 0.55, bounceGain);
    } else if (surface === "window") {
      // Window (same character as the old rim sound — deep steel ring)
      const vol = strength * 0.15;
      const impactFreq = (55 + intensity * 25) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        impactFreq * 1.5,
        impactFreq,
        0.015,
        0.14,
        vol * 0.65,
        bounceGain,
      );
      const ringBase = (85 + intensity * 35 + Math.random() * 15) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        ringBase * 1.03,
        ringBase,
        0.03,
        0.7 + intensity * 0.35,
        vol * 0.9,
        bounceGain,
      );
      tone(
        ctx,
        now,
        "sine",
        ringBase * 2.73,
        ringBase * 2.71,
        0.02,
        0.4 + intensity * 0.2,
        vol * 0.45,
        bounceGain,
      );
      noise(ctx, now, 200 + intensity * 100, 2.5, 0.05, vol * 0.4, bounceGain);
    } else {
      // Rim: rubber ball striking coated iron — sharp metallic clang with rubbery thud
      const vol = strength * 0.21;

      // Rubber thud: short, low — the ball's own body compressing against hard metal
      const thudFreq = (75 + intensity * 30) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        thudFreq * 1.6,
        thudFreq,
        0.008,
        0.09 + intensity * 0.04,
        vol * 0.7,
        bounceGain,
      );

      // Coated iron fundamental: thick steel tube bent into a ring resonates 70–100 Hz
      const ironBase = (72 + intensity * 22 + Math.random() * 10) * pitchJitter;
      tone(
        ctx,
        now,
        "sine",
        ironBase * 1.02,
        ironBase,
        0.01,
        0.45 + intensity * 0.3,
        vol * 0.95,
        bounceGain,
      );

      // Inharmonic second partial (coated tube bending mode ~2.4×, fades faster than fundamental)
      tone(
        ctx,
        now,
        "sine",
        ironBase * 2.42,
        ironBase * 2.4,
        0.008,
        0.22 + intensity * 0.12,
        vol * 0.5,
        bounceGain,
      );

      // Third partial (fades quickly — gives the initial metallic clang)
      tone(
        ctx,
        now,
        "sine",
        ironBase * 3.85,
        ironBase * 3.83,
        0.005,
        0.07,
        vol * 0.28,
        bounceGain,
      );

      // Mid attack transient — clang of rubber on metal
      noise(ctx, now, 280 + intensity * 120, 3.5, 0.038, vol * 0.5, bounceGain);

      // Low coating "thock" — coating deadens the impact slightly
      noise(ctx, now, 90 + intensity * 30, 4.0, 0.025, vol * 0.3, bounceGain);
    }
  }

  private effectInput(
    position: Position,
    effect?: AcousticEffect,
    durationMs = 700,
  ) {
    const emitter = this.acoustics!.source(position, { effect });
    setTimeout(emitter.release, durationMs);
    return emitter.input;
  }

  public playWoodBreak(position: [number, number, number]) {
    if (!this.ctx || !this.analyserOut) return;
    if (this.rangeSounds?.play("splinter", position, { effect: "break" }))
      return;
    const ctx = this.ctx,
      now = ctx.currentTime;
    const destination = this.effectInput(position, "break");
    // A short hollow knock with several staggered fibre tears.
    tone(ctx, now, "sine", 270, 90, 0.095, 0.26, 0.14, destination);
    for (const [delay, frequency] of [
      [0, 3100],
      [0.017, 1640],
      [0.041, 2300],
      [0.087, 810],
    ])
      noise(ctx, now + delay, frequency, 0.82, 0.045, 0.39, destination);
  }

  public playTargetHit(position: Position, bullseye: boolean, local = true) {
    if (!this.ctx || !this.analyserOut) return;
    const effect = local ? "hit" : "collision";
    if (
      this.rangeSounds?.play("ceramic", position, {
        rate: bullseye ? 1.35 : 1,
        effect,
      })
    )
      return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const destination = this.effectInput(position, effect);
    // A crisp ceramic tap, then two short, slightly inharmonic resonances.
    const pitch = (bullseye ? 1760 : 1230) * (0.985 + Math.random() * 0.03);
    noise(ctx, now, 3200, 0.9, 0.028, 0.25, destination);
    tone(ctx, now, "sine", pitch * 1.02, pitch, 0.012, 0.19, 0.19, destination);
    tone(
      ctx,
      now,
      "sine",
      pitch * 2.34,
      pitch * 2.31,
      0.01,
      0.075,
      0.08,
      destination,
    );
  }

  public playCeramicSound(position: [number, number, number]) {
    if (!this.ctx || !this.analyserOut) return;
    if (this.rangeSounds?.play("shatter", position, { effect: "break" }))
      return;
    const ctx = this.ctx,
      now = ctx.currentTime;
    const destination = this.effectInput(position, "break");
    noise(ctx, now, 3700, 1.2, 0.068, 0.31, destination);
    for (const [delay, freq] of [
      [0, 2450],
      [0.026, 1710],
      [0.081, 3080],
      [0.119, 2330],
    ]) {
      tone(
        ctx,
        now + delay,
        "sine",
        freq,
        freq * 0.96,
        0.046,
        0.18,
        0.11,
        destination,
      );
    }
  }

  public playImpact(position: Position, surface: ImpactSurface, local = true) {
    const effect = local ? "hit" : "collision";
    const clip = isStone(surface) ? "concrete" : surface;
    if (this.rangeSounds?.play(clip, position, { effect })) return;
    this.contactFallback(position, 1, 3400, effect);
  }

  public playBump(
    position: Position,
    clip: Bump,
    intensity: number,
    pitch: number,
  ) {
    if (
      this.rangeSounds?.play(clip, position, {
        rate: pitch,
        intensity,
        effect: "collision",
      })
    )
      return;
    this.contactFallback(position, intensity, 950, "collision");
  }

  private contactFallback(
    position: Position,
    intensity: number,
    hz: number,
    effect: AcousticEffect,
  ) {
    if (!this.ctx || !this.acoustics) return;
    const ctx = this.ctx,
      out = this.effectInput(position, effect);
    noise(ctx, ctx.currentTime, hz, 0.8, 0.06, 0.43 * intensity, out);
    tone(
      ctx,
      ctx.currentTime,
      "sine",
      210,
      82,
      0.06,
      0.095,
      0.25 * intensity,
      out,
    );
  }

  public playReload(
    position: Position,
    action: boolean | BoltCue | RevolverCue,
  ) {
    if (typeof action === "boolean")
      this.rangeSounds?.play(action ? "slide" : "bolt", position);
    else if (action === "pop")
      this.rangeSounds?.play("bolt", position, { rate: 1.3, intensity: 0.76 });
    else if (action === "spin")
      this.rangeSounds?.play("tink", position, { rate: 1.65, intensity: 0.42 });
    else if (action === "align")
      this.rangeSounds?.play("tink", position, { rate: 1.4, intensity: 0.55 });
    else if (action === "reset")
      this.rangeSounds?.play("slide", position, { rate: 0.95 });
    else if (action === "single" || action === "clip")
      this.rangeSounds?.play("tink", position, {
        rate: action === "single" ? 1.25 : 0.84,
      });
    else if (action === "eject")
      this.rangeSounds?.play("slide", position, { rate: 0.79 });
    else this.rangeSounds?.play("bolt", position, { rate: 0.85 });
  }

  public playCasing(position: Position, speed: number, pitch: number) {
    this.rangeSounds?.play("brass", position, {
      rate: pitch,
      intensity: Math.min(1, speed / 5),
    });
  }

  public playMenu() {
    if (this.dryGain) this.rangeSounds?.play("menu", this.dryGain);
  }

  public playBasket(position: Position) {
    this.rangeSounds?.play("basket", position);
  }

  public playHandling(position: Position, action: HandlingSound, strength = 1) {
    const sounds = this.rangeSounds;
    if (!sounds) return;
    switch (action) {
      case "pickup":
        sounds.play("soft", position, { intensity: 0.85 });
        break;
      case "throw":
        sounds.play("throw", position, {
          rate: 0.88 + 0.2 * strength,
          intensity: 0.5 + 0.5 * strength,
        });
        break;
      case "rackBall":
        sounds.play("padded", position);
        sounds.play("floor", position, { intensity: 0.55 });
        break;
      case "rackGun":
        sounds.play("clatter", position, { intensity: 0.85 });
        break;
    }
  }

  public playWeaponSound(
    position: [number, number, number],
    profile: "pistol" | "rifle" | "smg" | "explosion" | "heavy" | "revolver",
  ) {
    if (!this.ctx || !this.analyserOut) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (profile === "explosion") {
      // A Dragon can set off both drums on the same step. Stagger their
      // attacks without building a playback queue during a longer barrage.
      const delay = Math.min(0.138, Math.max(0, this.nextBlast - now));
      const intensity = delay ? 0.72 : 1;
      const crack = now + delay;
      this.nextBlast = crack + 0.069;
      if (
        this.rangeSounds?.play(profile, position, {
          effect: "explosion",
          rate: delay ? 0.95 : 1,
          intensity,
          delay,
        })
      )
        return;
      // Keep the two attacks distinct while the bank is loading.
      const out = this.effectInput(position, "explosion", 2100);
      const boom = crack + 0.076;
      noise(ctx, crack, 2800, 0.7, 0.14, 1.45 * intensity, out);
      tone(ctx, boom, "triangle", 136, 46, 0.16, 1.7, 0.65 * intensity, out);
      noise(ctx, boom, 240, 0.7, 1.6, 1.9 * intensity, out);
      return;
    }
    if (profile === "revolver") {
      // A short, low pistol report with a separate metallic index click.
      if (
        this.rangeSounds?.play("pistol", position, {
          effect: "gunshot",
          rate: 0.81,
          intensity: 1.2,
        })
      ) {
        this.rangeSounds.play("tink", position, {
          delay: 0.125,
          rate: 1.46,
          intensity: 0.44,
        });
        return;
      }
      const out = this.effectInput(position, "gunshot");
      noise(ctx, now, 2600, 0.82, 0.095, 1, out);
      tone(ctx, now + 0.007, "triangle", 152, 48, 0.1, 0.23, 0.44, out);
      return;
    }
    if (this.rangeSounds?.play(profile, position, { effect: "gunshot" })) {
      if (profile === "pistol")
        this.rangeSounds.play("slide", position, {
          rate: 0.85,
          intensity: 0.9,
          delay: 0.034,
        });
      return;
    }
    const destination = this.effectInput(position, "gunshot");
    if (profile === "heavy") {
      // Keep the B-36's crack ahead of its low punch while the bank loads.
      noise(ctx, now, 3900, 0.75, 0.07, 1.1, destination);
      noise(ctx, now + 0.004, 1450, 0.7, 0.12, 0.85, destination);
      tone(
        ctx,
        now + 0.018,
        "triangle",
        124,
        42,
        0.09,
        0.36,
        0.44,
        destination,
      );
      return;
    }
    const volume = weaponVolume[profile];
    tone(
      ctx,
      now,
      "sawtooth",
      profile === "pistol" ? 180 : 130,
      25,
      0.12,
      0.12,
      volume,
      destination,
    );
    noise(ctx, now, 1600, 1, 0.055, volume * 0.65, destination);
  }
}
