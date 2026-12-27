import { type Euler, MathUtils, type Vector3 } from "three";
import {
  type BoltAction,
  CLIP_RELOAD,
  OPEN_SECONDS,
  SEAT_FRACTION,
  SINGLE_SECONDS,
} from "@/gameplay/equipment/boltAction";

// Times relative to the start of the opening or closing stroke. The hand
// takes most of the cycle to reach the handle, change grip and reverse.
export const BOLT_MOTION = {
  lift: 0.23,
  raised: 0.32,
  pull: 0.405,
  ram: 0.075,
  forward: 0.195,
  turn: 0.3,
} as const;

// Reach speed immediately and feather the last few millimetres.
export function snap(age: number, start: number, end: number) {
  const t = MathUtils.clamp((age - start) / (end - start), 0, 1);
  return 1 - (1 - t) ** 3;
}

// A push accelerates right up to the mechanical stop.
export function drive(age: number, start: number, end: number) {
  const t = MathUtils.clamp((age - start) / (end - start), 0, 1);
  return t * t;
}

export function drahovRecoil(age: number) {
  // The shot leaves at zero travel. Catch the impulse inside one 60 Hz
  // frame, then let a critically damped return die out under the shoulder.
  if (age <= 0 || age >= 0.22) return 0;
  if (age < 0.012) return 0.115 * snap(age, 0, 0.012);
  const t = (age - 0.012) * 24;
  return (
    0.115 * (1 + t) * Math.exp(-t) * (1 - MathUtils.smoothstep(age, 0.15, 0.22))
  );
}

// A short forceful stroke followed by a softer release in the supporting arm.
function impact(age: number, contact: number, push: number, settle: number) {
  return (
    drive(age, contact - push, contact) *
    (1 - MathUtils.smoothstep(age, contact, contact + settle))
  );
}

export function drahovMotion(
  pivot: Vector3,
  angles: Euler,
  bolt: BoltAction,
  now: number,
  shotAge: number,
  width: number,
  height: number,
  reload: number,
) {
  const { phase, since } = bolt;
  const age = now - since;
  if (phase === "extract" || phase === "lift") {
    angles.z +=
      0.065 *
      snap(age, BOLT_MOTION.lift, BOLT_MOTION.raised) *
      (1 - MathUtils.smoothstep(age, BOLT_MOTION.raised, OPEN_SECONDS));
  }
  // The rear stop straddles extraction and closing, including the last
  // shot when the bolt stays open. Time it from the shot across that cut.
  if (shotAge < OPEN_SECONDS + 0.11) {
    const pull = impact(
      shotAge,
      OPEN_SECONDS,
      OPEN_SECONDS - BOLT_MOTION.pull,
      0.11,
    );
    pivot.z += 0.022 * pull;
    angles.x += 0.014 * height * pull;
  }
  if (phase === "close") {
    const ram = impact(
      age,
      BOLT_MOTION.forward,
      BOLT_MOTION.forward - BOLT_MOTION.ram,
      0.14,
    );
    pivot.z -= 0.021 * ram;
    angles.z -= 0.056 * ram;
  }
  if (phase === "single") {
    const push = impact(age, SINGLE_SECONDS * SEAT_FRACTION, 0.085, 0.11);
    pivot.y -= 0.017 * push * height;
    angles.x -= 0.018 * push * height;
    angles.y -= 0.024 * push * width;
    angles.z -= 0.052 * push;
  }
  if (phase !== "clip") return;

  // Bring the port up early, steady it while aligning the strip, then
  // follow the stack, the forward stroke and the turn with separate jolts.
  const clip = CLIP_RELOAD;
  const brace = snap(age, clip.approach, clip.aligned) * reload;
  const push = impact(age, clip.seated, clip.seated - clip.push, 0.17);
  const reset = impact(age, clip.forward, clip.forward - clip.ram, 0.17);
  const turn = impact(age, clip.shut, clip.shut - clip.turn, 0.135);
  pivot.x += (0.036 * brace - 0.018 * reset) * width;
  // The reach itself brings the port up in the frame. At narrow FOV
  // leave room for the forward stroke without lifting above ready.
  const lift = Math.min(0.105, 0.086 * height);
  pivot.y += (lift * brace - 0.023 * push - 0.011 * turn) * height;
  pivot.z -= 0.06 * brace + 0.032 * reset;
  angles.x +=
    (0.035 * brace - 0.022 * push + 0.014 * reset - 0.018 * turn) * height;
  angles.y += (0.14 * brace - 0.046 * reset) * width;
  angles.z += 0.46 * brace - 0.065 * push - 0.115 * turn;
}
