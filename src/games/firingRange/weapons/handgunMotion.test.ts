import { Euler, PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { GRAVITY } from "@/constants/physics";
import { HeldAim } from "@/gameplay/equipment/HeldAim";
import { Recoil } from "./recoil";
import { SWING } from "@/gameplay/equipment/revolver";
import { RangeSession } from "../RangeSession";
import {
  WEAPONS,
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
} from "@/gameplay/equipment/weapons";
import { GunPose, ShotSpread, recoilTravel, type EquippedGun } from "./gunPose";
import { HandgunCarry } from "./handgunMotion";
import { slideTravel } from "./gunModels";

const forward = new Vector3(0, 0, -1);
const camera = new PerspectiveCamera(65, 16 / 9, 0.01, 150);
function fixture(key: "kestrel" | "falcon9" = "kestrel") {
  const pose = new GunPose(),
    range = new RangeSession(),
    state = freshWeapon(key);
  const def = WEAPONS[key];
  const gun: EquippedGun = {
    id: 29,
    ownerVersion: 1,
    reset: 0,
    lock: -1,
    whipUntil: 0,
    state,
    time: 0,
    movementLag: new Vector3(),
    spread: new ShotSpread(def, forward),
    sprint: 0,
    sprinting: false,
    bob: 0,
  };
  function sample(time: number, ahead = 0, ray = forward) {
    gun.time = time;
    pose.solve(def, gun, camera, ray, range, () => 10, ahead);
    return [...pose.position.toArray(), ...pose.rotation.toArray()];
  }
  return { sample, pose, state, gun, def };
}

it("keeps the previous arc through ignition and still lets the player pull down", () => {
  const { sample, pose, state, def } = fixture();
  const rest = sample(0);
  const pitch = () => new Euler().setFromQuaternion(pose.rotation, "YXZ").x;
  const neutral = pitch();
  advanceWeapon(state, "kestrel", 0, true, true);
  sample(0.011);
  expect(pitch() - neutral).toBeLessThan(0.02);
  expect(recoilTravel(def, 0.011)).toBeCloseTo(0.018, 6);
  const before = sample(def.interval);
  const angle = pitch() - neutral;
  expect(angle).toBeGreaterThan(0.02);
  const muzzle = pose.muzzle.clone();
  const axis = pose.forward.clone();
  const h = 1e-6;
  const left = sample(def.interval - h);
  expect(advanceWeapon(state, "kestrel", def.interval, true, true, 0.8)).toBe(
    1,
  );
  expect(sample(def.interval)).toEqual(before);
  expect(pose.muzzle).toEqual(muzzle);
  expect(pose.shotDirection(0)).toEqual(axis);
  sample(def.interval + h).forEach((v, i) =>
    expect(Math.abs((v + left[i] - 2 * before[i]) / h)).toBeLessThan(0.002),
  );
  sample(def.interval, 0, new Vector3(0, -Math.tan(angle), -1).normalize());
  expect(Math.abs(pitch() - neutral)).toBeLessThan(0.002);
  expect(sample(1)).toEqual(rest);
  expect(recoilTravel(WEAPONS.falcon9, 0.12)).toBe(0);
  expect(slideTravel(0.12)).toBe(0);
});

it("lifts the front sight clear of its rest line, stays high through the firing interval and dips once", () => {
  const { sample, pose, state, def } = fixture();
  const aim = new HeldAim();
  const recoil = new Recoil();
  const sight = new Vector3();
  const ray = new Vector3();
  aim.reset(def, camera.quaternion);
  advanceWeapon(state, "kestrel", 0, true, true);
  recoil.kick(aim, camera.quaternion, def, 0);
  // Centre of the exported front blade at 1920 × 1080. Include the actual
  // tracking spring and the perspective change from the moving wrist.
  let tick = 0;
  const height = Array.from({ length: 501 }, (_, ms) => {
    const t = ms / 1000;
    while ((tick + 1) / 60 <= t) {
      tick++;
      recoil.advance(aim, camera.quaternion, forward, tick / 60, 1 / 60);
    }
    const ahead = t - tick / 60;
    sample(tick / 60, ahead, aim.sample(ahead, ray));
    sight
      .set(0, 0.04235, -0.18431)
      .applyQuaternion(pose.rotation)
      .add(pose.position)
      .project(camera);
    expect(sight.x * 960).toBeGreaterThan(140);
    return sight.y * 540;
  });
  const rise = height.map((y) => y - height[0]);
  const peak = Math.max(...rise);
  expect(peak).toBeGreaterThan(155);
  expect(peak).toBeLessThan(161);
  expect(rise.indexOf(peak)).toBeGreaterThanOrEqual(45);
  expect(rise.indexOf(peak)).toBeLessThanOrEqual(60);
  expect(rise[66]).toBeGreaterThan(peak - 8);
  expect(rise[100]).toBeGreaterThan(90);
  expect(rise[350]).toBeGreaterThan(12);
  expect(rise[430]).toBeLessThan(-6);
  expect(Math.min(...rise)).toBeGreaterThan(-13);
  expect(rise.slice(480).every((px) => Math.abs(px) < 1)).toBe(true);
  expect(rise.filter((v, i) => v < 0 && rise[i - 1] >= 0)).toHaveLength(1);
});

it("lengthens recovery as the arm tires without a second bounce on the way down", () => {
  const { state, def, pose, sample } = fixture();
  const recoil = new Recoil();
  const aim = new HeldAim();
  aim.reset(def, camera.quaternion);
  const sight = new Vector3();
  let duration = 0;
  // Solve on a fixed aim line to isolate the two overlapping wrist arcs.
  for (let shot = 0; shot < 6; shot++) {
    const time = shot * def.interval;
    advanceWeapon(state, "kestrel", time, true, true, recoil.stamina(time));
    recoil.kick(aim, camera.quaternion, def, time);
    expect(state.revolver!.recovery).toBeGreaterThan(duration);
    duration = state.revolver!.recovery;
    let lowest = Infinity;
    for (let ms = 90; ms < 350; ms += 5) {
      sample(time, ms / 1000);
      const height =
        sight
          .set(0, 0.04235, -0.18431)
          .applyQuaternion(pose.rotation)
          .add(pose.position)
          .project(camera).y * 540;
      lowest = Math.min(height, lowest);
      expect(height - lowest).toBeLessThan(1);
    }
  }
  expect(duration).toBeCloseTo(0.567, 3);
});

it.each([0, 4])(
  "keeps the hand moving through every loading stroke with %i live",
  (ammo) => {
    const { state, sample } = fixture();
    state.ammo = ammo;
    reloadWeapon(state, "kestrel", 0);
    const stop = state.reloadUntil - SWING.close;
    const frames = [];
    for (let tick = 0; tick / 60 < stop; tick++) {
      const now = tick / 60;
      advanceWeapon(state, "kestrel", now, false, false);
      frames.push(sample(now));
    }
    // No five-frame block of identical poses while a cartridge approaches.
    for (let i = Math.round(SWING.open * 60); i < frames.length - 4; i++) {
      const start = frames[i];
      const moves = frames
        .slice(i + 1, i + 5)
        .some((p) => p.some((v, j) => Math.abs(v - start[j]) > 0.0001));
      expect(moves, "tick " + i).toBe(true);
    }
  },
);

it.each(["falcon9", "kestrel"] as const)(
  "samples %s recoil and changes of stride without advancing simulation time",
  (key) => {
    const { sample, gun, state } = fixture(key);
    advanceWeapon(state, key, 0, true, true);
    for (const t of [0.009, 0.035, 0.066, 0.091, 0.196, 0.35])
      expect(sample(0, t)).toEqual(sample(t));
    const run = (hz: number) => {
      const carry = new HandgunCarry();
      gun.carry = carry;
      const velocity = new Vector3(1, 0, -5);
      const result = [];
      let height = 1.7;
      carry.advance(new Vector3(), 1 / hz, height);
      for (const [sprint, vertical] of [
        [1, 3],
        [0, -3],
        [1, 0],
        [0, 0],
      ]) {
        carry.sprint.goal = sprint;
        for (let i = 0; i < hz / 6; i++) {
          const now = i / hz;
          height += vertical / hz;
          carry.advance(velocity, 1 / hz, height);
          const before = sample(now);
          sample(now, 0.5 / hz);
          expect(sample(now)).toEqual(before);
        }
        result.push(...sample(0.2));
      }
      return result;
    };
    const base = run(30);
    for (const hz of [60, 120, 144])
      run(hz).forEach((v, i) => expect(v).toBeCloseTo(base[i], 9));
  },
);

it.each([0, 2, 4, 5])(
  "keeps pose and velocity continuous through a reload with %i live, including an early close",
  (ammo) => {
    const { sample, state } = fixture();
    state.ammo = ammo;
    reloadWeapon(state, "kestrel", 0);
    const stop = ammo === 2;
    const at = (t: number) => {
      const x = sample(t);
      advanceWeapon(
        state,
        "kestrel",
        t,
        stop && t === 0.83,
        stop && t === 0.83,
      );
      const y = sample(t);
      y.forEach((v, i) => expect(v).toBeCloseTo(x[i], 7));
      const h = 0.000001,
        prev = sample(t - h),
        next = sample(t + h);
      y.forEach((v, i) =>
        expect(Math.abs((prev[i] + next[i] - 2 * v) / h)).toBeLessThan(0.002),
      );
    };
    at(SWING.eject);
    at(SWING.open);
    if (stop) at(0.83);
    at(SWING.open + (ammo ? SWING.seat : SWING.release));
    if (ammo === 4) at(SWING.open + SWING.insert);
    at(state.reloadUntil - SWING.close);
    at(state.reloadUntil - SWING.close + SWING.latch);
    at(state.reloadUntil);
  },
);

it.each(["kestrel", "falcon9"] as const)(
  "retains %s parallax and drop correction with a lower grip",
  (key) => {
    const { pose, def, sample } = fixture(key);
    sample(0);
    const seconds = (-10 - pose.muzzle.z) / (def.speed * pose.forward.z);
    const hit = pose.muzzle
      .clone()
      .addScaledVector(pose.forward, seconds * def.speed);
    hit.y += 0.5 * GRAVITY * seconds ** 2;
    expect(Math.hypot(hit.x, hit.y)).toBeLessThan(0.0001);
  },
);

it.each([0, 4, 2])(
  "winds out, rolls before the drum and reacts on the latch with %i live",
  (ammo) => {
    const { sample, state, pose } = fixture();
    state.ammo = ammo;
    reloadWeapon(state, "kestrel", 0);
    const rolls: number[] = [];
    const shut: number[] = [];
    for (let tick = 0; tick < 120; tick++) {
      const t = tick / 60;
      const stop = ammo === 2 && tick === 47;
      advanceWeapon(state, "kestrel", t, stop, stop);
      const r = state.revolver!;
      if (r.phase === "close") {
        sample(t);
        if (r.cue === "shut") shut.push(rolls.length);
        rolls.push(new Euler().setFromQuaternion(pose.rotation, "YXZ").z);
      }
    }
    expect(rolls).toHaveLength(23);
    expect(shut).toEqual([14]);
    expect(rolls[5]).toBeLessThan(rolls[0] - 0.15);
    expect(rolls[8]).toBeGreaterThan(rolls[5] + 0.19);
    expect(rolls[14]).toBeGreaterThan(rolls[5] + 0.55);
    expect(rolls[15]).toBeLessThan(rolls[14] - 0.04);
    expect(rolls[21]).toBeGreaterThan(rolls[22]);
  },
);
