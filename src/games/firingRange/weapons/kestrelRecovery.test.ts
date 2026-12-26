import { Euler, Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";
import type { WristStroke } from "@/gameplay/equipment/revolver";
import { advanceWeapon, freshWeapon } from "@/gameplay/equipment/weapons";
import { kickWrist } from "./kestrelRecovery";

function fire(shot: number, stamina = 1, strength = 1) {
  const state = freshWeapon("kestrel");
  state.shots = shot - 1;
  advanceWeapon(state, "kestrel", 0, true, true, stamina, strength);
  return state.revolver!.stroke!;
}

function sample(stroke: WristStroke, t: number) {
  const position = new Vector3();
  const angles = new Euler(0, 0, 0, "YXZ");
  kickWrist(position, angles, new Quaternion(), t, stroke, new Vector3());
  // Follow the grip point instead of measuring the pivot's translation
  // as the barrel rotates around it.
  const grip = new Vector3(0, -0.052, 0.045);
  const hand = grip.clone().applyEuler(angles).add(position).sub(grip);
  return [angles.x, angles.y, angles.z, ...hand.toArray()];
}

it("keeps the impact clean, leads with the wrist and stops without a velocity step", () => {
  const h = 1e-6;
  for (const stamina of [0, 0.5, 1]) {
    const stroke = fire(3, stamina);
    const quiet = { ...stroke, tremorScale: 0 };
    const end = stroke.duration;
    expect(sample(stroke, 0.018)).toEqual(sample(quiet, 0.018));
    const lead = sample(stroke, 0.1);
    const base = sample(quiet, 0.1);
    expect(lead[0]).not.toBeCloseTo(base[0], 6);
    for (let i = 3; i < 6; i++) expect(lead[i]).toBeCloseTo(base[i], 10);
    expect(sample(stroke, 0.5)).toEqual(sample(quiet, 0.5));
    for (const t of [0.075, 0.101, 0.33, Math.min(0.5, end), end]) {
      const left = sample(stroke, t - h);
      const mid = sample(stroke, t);
      sample(stroke, t + h).forEach((v, i) =>
        expect(Math.abs((v + left[i] - 2 * mid[i]) / h)).toBeLessThan(0.001),
      );
    }
    expect(sample(stroke, end)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(sample(stroke, 2)).toEqual(sample(stroke, end));
  }
});

it("varies the hang and catch while bounding even the weakest tired arm", () => {
  const peaks = new Set<number>();
  const catches = new Set<number>();
  const maxima = Array<number>(6).fill(0);
  for (let i = 1; i <= 24; i++) {
    const rested = fire(i);
    const pitch = Array.from(
      { length: 95 },
      (_, n) => sample(rested, n * 0.005)[0],
    );
    peaks.add(pitch.lastIndexOf(Math.max(...pitch)));
    catches.add(pitch.indexOf(Math.min(...pitch)));
    const tired = fire(i, 0, 0.25);
    const quiet = { ...tired, tremorScale: 0 };
    for (let ms = 0; ms <= 500; ms += 5) {
      const base = sample(quiet, ms / 1000);
      sample(tired, ms / 1000).forEach((v, j) => {
        maxima[j] = Math.max(maxima[j], Math.abs(v - base[j]));
      });
    }
  }
  expect(peaks.size).toBeGreaterThan(1);
  expect(catches.size).toBeGreaterThan(1);
  // Added pitch, yaw, roll (rad) and hand displacement (m).
  const bounds = [0.038, 0.048, 0.06, 0.0085, 0.0064, 0.0073];
  maxima.forEach((v, i) => {
    expect(v).toBeGreaterThan(bounds[i] / 3);
    expect(v).toBeLessThan(bounds[i]);
  });
});

it("shakes less with stronger arms and more with spent stamina", () => {
  function shake(stroke: WristStroke) {
    const quiet = { ...stroke, tremorScale: 0 };
    let energy = 0;
    for (let ms = 150; ms <= 350; ms += 5) {
      const base = sample(quiet, ms / 1000);
      const actual = sample(stroke, ms / 1000);
      for (let i = 0; i < 3; i++) energy += (actual[i] - base[i]) ** 2;
    }
    return Math.sqrt(energy);
  }
  const rested = shake(fire(1));
  expect(shake(fire(1, 1, 1.5))).toBeLessThan(0.9 * rested);
  expect(shake(fire(1, 0.14))).toBeGreaterThan(2 * rested);
});
