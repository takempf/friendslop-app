import { MathUtils, type Euler, type Quaternion, type Vector3 } from "three";
import { settle } from "@/gameplay/equipment/poseMotion";
import type { WristStroke } from "@/gameplay/equipment/revolver";

// Raised cosine, with zero value and slope at each end.
function envelope(t: number, start: number, end: number) {
  if (t <= start || t >= end) return 0;
  return Math.sin((Math.PI * (t - start)) / (end - start)) ** 2;
}

// Each mode advances by a different phase per shot. There is no oscillator
// state to step during previews, or random draw shared with spread or kick.
function wave(time: number, hz: number, phase: number) {
  return Math.sin(2 * Math.PI * hz * time + phase);
}

// Carry the weight just below the aim line, then relax to zero velocity.
function recover(u: number, catchAt: number, dip: number) {
  return (
    (1 + dip) * MathUtils.smoothstep(u, 0, catchAt) -
    dip * MathUtils.smoothstep(u, catchAt, 1)
  );
}

// Rotate the bore around the grip before sampling the launch direction.
// Time and angles are in seconds and radians, translations in metres.
export function kickWrist(
  pivot: Vector3,
  angles: Euler,
  view: Quaternion,
  now: number,
  stroke: WristStroke,
  temp: Vector3,
  weight = 1,
) {
  const { shot, duration, tremorScale } = stroke;
  const age = now - stroke.start;
  if (weight === 0 || age <= 0 || age >= duration) return;

  // The initial strike is clean. Vary the crest and the hold before the
  // descent. The late catch changes depth and timing, keeping the original
  // stamina-dependent deadline and the same aim for paced shots.
  const side = Math.sin(shot * 2.4);
  const crest = Math.sin(shot * 3.91);
  const hang = 0.098 + 0.014 * Math.sin(shot * 1.67);
  const attack = settle(age, 0.001, 0.044);
  const drive =
    weight *
    settle(age, 0.003, 0.045) *
    (1 - MathUtils.smoothstep(age, hang, 0.3));
  const peak = weight * crest * envelope(age, 0.024, 0.215);
  const u = (age - 0.068) / (duration - 0.068);
  const paced = 0.5;
  const brake = envelope(age, 0.33, paced);
  const delay = 0.014 * Math.sin(shot * 1.235) * brake;
  const dip = 0.012 * Math.sin(shot * 2.81) * brake;
  const rise = weight * (attack - recover(u, 0.91 + delay, 0.05 + dip));
  const lift = weight * (attack - recover(u, 0.925 + delay, 0.06 + dip));
  const twist =
    weight * settle(age, 0.013, 0.078) * (1 - MathUtils.smoothstep(u, 0.04, 1));

  // Slow corrections dominate. The fingers add a lighter, faster tremor.
  // Let the muzzle sweep a shallow hook before the grip catches up.
  const end = Math.min(duration, paced);
  const wrist = weight * tremorScale * envelope(age, 0.075, end);
  const hook = weight * Math.sin(shot * 4.58) * envelope(age, 0.091, 0.387);
  const lagSeconds = 0.026;
  const lag = age - lagSeconds;
  const pullPhase = shot * 2.21 + 1.18;
  const steerPhase = shot * 4.05;
  const turnPhase = shot * 1.76;
  const pull = wave(age, 4.3, pullPhase);
  const steer = wave(age, 5.6, steerPhase);
  const turn = wave(age, 6.7, turnPhase);
  const tremor = wave(age, 9.2, shot * 5.53);
  temp.set(0, -0.052, 0.045).applyEuler(angles);
  const { x, y, z } = temp;
  angles.x +=
    rise * 0.308 +
    drive * 0.136 +
    peak * 0.011 +
    wrist * (0.008 * pull + 0.003 * turn + 0.0015 * tremor);
  angles.z -=
    (0.091 + 0.043 * side) * twist +
    0.012 * hook +
    wrist * (0.012 * turn - 0.006 * steer + 0.002 * tremor);
  angles.y +=
    0.038 * side * twist -
    0.075 * drive +
    0.018 * hook +
    wrist * (0.01 * steer - 0.004 * pull - 0.002 * tremor);

  // Reuse the slower modes 26 ms behind the wrist and add a separate
  // forearm sweep. Both envelopes need to reach zero by the same time.
  const arm = weight * tremorScale * envelope(lag, 0.075, end - lagSeconds);
  const sweep = wave(lag, 4.85, shot * 3.43);
  const dx = arm * (0.0012 * sweep - 0.0016 * wave(lag, 5.6, steerPhase));
  const dy = arm * (0.0014 * wave(lag, 4.3, pullPhase) + 0.0007 * sweep);
  const dz = arm * (0.0018 * sweep + 0.0006 * wave(lag, 6.7, turnPhase));
  temp.set(0, -0.052, 0.045).applyEuler(angles);
  pivot.add(
    temp
      .set(
        x - temp.x - 0.006 * side * twist - 0.0025 * drive - 0.002 * hook + dx,
        y - temp.y + 0.03 * lift + 0.018 * drive + 0.0014 * peak + dy,
        z - temp.z + 0.004 * lift * lift + dz,
      )
      .applyQuaternion(view),
  );
}
