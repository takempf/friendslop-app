import { Euler, PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { GRAVITY } from "@/constants/physics";
import { HeldAim } from "@/gameplay/equipment/HeldAim";
import { Recoil } from "./recoil";
import { SWING } from "@/gameplay/equipment/revolver";
import { flightPosition } from "../ballistics/ballistics";
import { RangeSession } from "../RangeSession";
import {
  WEAPONS,
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
} from "@/gameplay/equipment/weapons";
import { GunPose, ShotSpread, recoilTravel, type EquippedGun } from "./gunPose";
import { displayCamera, ViewImpulse } from "@/engine/rendering/displayCamera";
import { HandgunCarry, kestrelViewKick } from "./handgunMotion";
import { slideTravel } from "./gunModels";

const forward = new Vector3(0, 0, -1);
const camera = new PerspectiveCamera(65, 16 / 9, 0.01, 150);
function fixture(
  key: "kestrel" | "falcon9" = "kestrel",
  view = camera,
  distance = 10,
) {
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
    pose.solve(def, gun, view, ray, range, () => distance, ahead);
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
  expect(pitch() - neutral).toBeGreaterThan(0.08);
  expect(recoilTravel(def, 0.011)).toBeCloseTo(0.031, 6);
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

it("replays the same recovery through different render previews", () => {
  function path(fps: number) {
    const { sample, state } = fixture();
    const shared = [];
    for (let frame = 0; frame <= fps; frame++) {
      const t = frame / fps;
      if (!state.shots) advanceWeapon(state, "kestrel", 0, true, true);
      if (state.shots === 1 && t >= 0.35)
        advanceWeapon(state, "kestrel", 0.35, true, true, 0.76);
      const tick = Math.floor(t * 60) / 60;
      const transform = sample(tick, t - tick);
      if (frame % (fps / 6) === 0) shared.push(transform);
    }
    return shared;
  }
  expect(path(30)).toEqual(path(144));
  expect(path(60)).toEqual(path(30));
});

// Fixed aim at 25 m, including the tracking spring, seeded cone and
// interpolation between the same 60 Hz flight samples as the range.
function misses(ticks: number, firstShot = 0) {
  const { sample, state, def, pose, gun } = fixture("kestrel", camera, 25);
  state.shots = firstShot;
  const aim = new HeldAim();
  const recoil = new Recoil();
  aim.reset(def, camera.quaternion);
  const distances = [];
  for (let tick = 0; tick <= 5 * ticks; tick++) {
    const now = tick / 60;
    const press = tick % ticks === 0;
    const spread = gun.spread.advance(forward, 0, 1 / 60);
    recoil.advance(aim, camera.quaternion, forward, now, 1 / 60);
    if (
      !advanceWeapon(state, "kestrel", now, press, press, recoil.stamina(now))
    )
      continue;
    sample(now, 0, aim.direction);
    const velocity = pose
      .shotDirection(spread)
      .clone()
      .multiplyScalar(def.speed);
    const steps = ((-25 - pose.muzzle.z) / velocity.z) * 60;
    const i = Math.floor(steps);
    const at = (n: number) =>
      flightPosition(pose.muzzle, velocity, n / 60, new Vector3());
    const hit = at(i).lerp(at(i + 1), steps - i);
    distances.push(Math.hypot(hit.x, hit.y));
    gun.spread.kick(recoil.kick(aim, camera.quaternion, def, now));
  }
  return distances;
}

it("retains paced accuracy and only varies follow-ups within the fast string", () => {
  // Reference distances from the smooth recovery, rounded to 0.1 mm.
  const expected: Record<number, number[]> = {
    30: [414, 604, 503, 432, 591, 439],
    42: [414, 576, 469, 453, 547, 479],
    60: [414, 575, 468, 454, 545, 480],
  };
  for (const ticks of [30, 42, 60]) {
    const paced = misses(ticks);
    expect(paced).toEqual(misses(ticks, 23));
    expect(paced.map((d) => Math.round(d * 10000))).toEqual(expected[ticks]);
  }
  const fast = Array.from({ length: 32 }, (_, i) => misses(21, i * 6));
  const mean = (i: number) =>
    fast.reduce((total, hits) => total + hits[i], 0) / fast.length;
  expect(new Set(fast.map((hits) => hits[1].toFixed(2))).size).toBeGreaterThan(
    6,
  );
  expect(Math.abs(mean(1) - 0.82)).toBeLessThan(0.08);
  expect(Math.abs(mean(5) - 2.62)).toBeLessThan(0.12);
});

it("kicks from the current look without accumulating or changing the input camera", () => {
  const view = new PerspectiveCamera(65, 9 / 16, 0.01, 150);
  view.rotation.set(-0.13, 0.57, -0.03, "YXZ");
  view.position.set(0.4, 1.74, -4);
  view.updateMatrixWorld();
  const eye = view.matrixWorld.clone();
  const impulse = new ViewImpulse();
  const rotation = new Euler();
  expect(kestrelViewKick(0, rotation)).toBeNull();
  const peak = kestrelViewKick(0.018, rotation)!;
  expect((peak.x * 180) / Math.PI).toBeCloseTo(1.375, 2);
  expect((peak.z * 180) / Math.PI).toBeCloseTo(-0.286, 2);
  const expected = view.clone().rotateX(peak.x).rotateZ(peak.z);
  for (let i = 0; i < 4; i++) impulse.present(view, peak);
  expect(
    displayCamera(view).quaternion.angleTo(expected.quaternion),
  ).toBeLessThan(1e-6);
  expect(view.matrixWorld).toEqual(eye);
  view.rotateY(0.2);
  view.fov = 83;
  view.updateProjectionMatrix();
  impulse.present(view, peak);
  expect(displayCamera(view).projectionMatrix).toEqual(view.projectionMatrix);
  expect(displayCamera(view).quaternion.angleTo(view.quaternion)).toBeCloseTo(
    0.0245,
    4,
  );
  expect(kestrelViewKick(0.19, rotation)).toBeNull();
  impulse.clear();
  expect(displayCamera(view)).toBe(view);
});

it.each([
  [1920, 1080, 158],
  [1080, 1945, 278],
])(
  "shows the stronger crest for two 30 Hz frames at %i × %i and retains the recovery tail",
  (width, height, baseline) => {
    const camera = new PerspectiveCamera(65, width / height, 0.01, 150);
    const impulse = new ViewImpulse();
    const rotation = new Euler();
    const { sample, pose, state, def } = fixture("kestrel", camera);
    const aim = new HeldAim();
    const recoil = new Recoil();
    const sight = new Vector3();
    const ray = new Vector3();
    aim.reset(def, camera.quaternion);
    advanceWeapon(state, "kestrel", 0, true, true);
    recoil.kick(aim, camera.quaternion, def, 0);
    // Project the exported front blade through the local display view,
    // including the tracking spring, wrist arc and camera counter-motion.
    let tick = 0;
    const positions = Array.from({ length: 501 }, (_, ms) => {
      const t = ms / 1000;
      while ((tick + 1) / 60 <= t) {
        tick++;
        recoil.advance(aim, camera.quaternion, forward, tick / 60, 1 / 60);
      }
      const ahead = t - tick / 60;
      sample(tick / 60, ahead, aim.sample(ahead, ray));
      const kick = kestrelViewKick(t, rotation);
      if (kick) impulse.present(camera, kick);
      else impulse.clear();
      sight
        .set(0, 0.04235, -0.18431)
        .applyQuaternion(pose.rotation)
        .add(pose.position)
        .project(displayCamera(camera));
      expect((sight.x * width) / 2).toBeGreaterThan(0.05 * height);
      return (sight.y * height) / 2;
    });
    const rise = positions.map((y) => y - positions[0]);
    const peak = Math.max(...rise);
    expect(peak / baseline).toBeGreaterThan(1.45);
    expect(peak / baseline).toBeLessThan(1.55);
    expect(rise[16]).toBeGreaterThan(0.06 * height);
    expect(rise[50]).toBeGreaterThan(0.95 * peak);
    for (let phase = 0; phase < 34; phase++) {
      const frames = Array.from(
        { length: 6 },
        (_, i) => rise[Math.round(phase + (i * 1000) / 30)],
      );
      expect(
        frames.filter((y) => y > 0.95 * peak).length,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(rise[350] / height).toBeGreaterThan(0.009);
    expect(rise[350] / height).toBeLessThan(0.018);
    expect(rise[430]).toBeLessThan(-0.005 * height);
    expect(Math.min(...rise)).toBeGreaterThan(-0.012 * height);
    expect(rise.slice(480).every((px) => Math.abs(px) < 1)).toBe(true);
    expect(rise.filter((v, i) => v < 0 && rise[i - 1] >= 0)).toHaveLength(1);
  },
);

it("frames the Raven upright and below the reticle on phones", () => {
  for (const aspect of [1080 / 1945, 1945 / 1080, 9 / 20]) {
    for (const fov of [50, 65, 100]) {
      const view = new PerspectiveCamera(fov, aspect, 0.01, 150);
      const { sample, pose } = fixture("falcon9", view);
      sample(0);
      expect(new Euler().setFromQuaternion(pose.rotation, "YXZ").z).toBeCloseTo(
        0,
        6,
      );
      const sight = new Vector3(0, 0.03, -0.1363)
        .applyQuaternion(pose.rotation)
        .add(pose.position)
        .project(view);
      expect(sight.x).toBeGreaterThan(0);
      expect(sight.x).toBeLessThan(0.9);
      expect(sight.y).toBeLessThan(-0.17);
      expect(sight.y).toBeGreaterThan(-0.7);
    }
  }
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
    expect(state.revolver!.stroke!.duration).toBeGreaterThan(duration);
    duration = state.revolver!.stroke!.duration;
    let lowest = Infinity;
    // A longer hang can keep lifting the wrist until 115 ms.
    for (let ms = 115; ms < 350; ms += 5) {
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

it("keeps walk bob continuous on the first frame of a reload", () => {
  const { gun, state, sample } = fixture();
  gun.carry = new HandgunCarry();
  gun.carry.advance(new Vector3(4, 0, 0), 0.25, 1.7);
  state.ammo = 4;
  const start = 0.15;
  const walking = sample(start);
  reloadWeapon(state, "kestrel", start);
  sample(start + 1e-6).forEach((v, i) => expect(v).toBeCloseTo(walking[i], 5));
});

it("blends out the last shot as the Kestrel swings open", () => {
  const fast = fixture(),
    rested = fixture();
  fast.state.ammo = 1;
  advanceWeapon(fast.state, "kestrel", 0, true, true, 0.1);
  rested.state.ammo = 0;
  const start = 1 / 60;
  const before = fast.sample(start);
  reloadWeapon(fast.state, "kestrel", start);
  reloadWeapon(rested.state, "kestrel", start);
  expect(fast.sample(start)).toEqual(before);
  for (const age of [SWING.pop, SWING.open]) {
    expect(fast.sample(start + age)).toEqual(rested.sample(start + age));
  }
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

it.each([
  [0, -1],
  [2, 79],
  [4, -1],
  [5, 145],
  [5, 167],
  [4, 161],
])(
  "keeps the hand continuous at every contact and tick with %i live, press at %i",
  (ammo, press) => {
    const { sample, state } = fixture();
    state.ammo = ammo;
    state.revolver!.spent = 6 - ammo;
    reloadWeapon(state, "kestrel", 0);
    const h = 1e-7;
    for (let i = 1; state.reloadUntil; i++) {
      const t = i / 60,
        prev = sample(t - h),
        before = sample(t);
      advanceWeapon(state, "kestrel", t, i === press, i === press);
      const y = sample(t),
        next = sample(t + h);
      for (let j = 0; j < y.length; j++) {
        if (
          Math.abs(before[j] - y[j]) > 1e-7 ||
          Math.abs(prev[j] + next[j] - 2 * y[j]) / h > 0.002
        )
          throw new Error(
            "pose or velocity discontinuity at tick " + i + ", component " + j,
          );
      }
    }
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
    for (let tick = 0; state.reloadUntil; tick++) {
      const t = tick / 60;
      const stop = ammo === 2 && tick === 53;
      advanceWeapon(state, "kestrel", t, stop, stop);
      const r = state.revolver!;
      if (r.phase === "close") {
        sample(t);
        if (r.cue === "shut") shut.push(rolls.length);
        rolls.push(new Euler().setFromQuaternion(pose.rotation, "YXZ").z);
      }
    }
    expect(rolls).toHaveLength(22);
    expect(shut).toEqual([15]);
    expect(rolls[7]).toBeLessThan(rolls[0] - 0.15);
    expect(rolls[10]).toBeGreaterThan(rolls[7] + 0.19);
    expect(rolls[15]).toBeGreaterThan(rolls[7] + 0.55);
    expect(rolls[16]).toBeLessThan(rolls[15] - 0.04);
  },
);

it("leads the opening crane with a left-right wrist snap, then tips up to eject", () => {
  const { sample, pose, state } = fixture();
  state.ammo = 3;
  state.revolver!.spent = 3;
  reloadWeapon(state, "kestrel", 0);
  function wrist(t: number) {
    advanceWeapon(state, "kestrel", t, false, false);
    sample(t);
    return new Euler().setFromQuaternion(pose.rotation, "YXZ");
  }
  const low = wrist(SWING.drop),
    wind = wrist(SWING.wind),
    start = wrist(SWING.swing),
    snap = wrist(SWING.throw);
  expect(wind.z).toBeLessThan(low.z - 0.15);
  expect(start.z).toBeGreaterThan(wind.z + 0.15);
  expect(snap.z).toBeGreaterThan(wind.z + 0.4);
  const rest = wrist(SWING.open);
  expect(wrist(SWING.open + SWING.eject).x).toBeGreaterThan(rest.x + 0.15);
});

it("hands recoil to the drop and the lift to a sprint without a velocity step", () => {
  const { sample, gun, state } = fixture();
  const h = 1e-7;
  advanceWeapon(state, "kestrel", 0, true, true);
  const start = 1 / 60;
  const before = sample(start - h),
    hit = sample(start);
  reloadWeapon(state, "kestrel", start);
  expect(sample(start)).toEqual(hit);
  const drop = sample(start + h);
  hit.forEach((v, j) =>
    expect(Math.abs(before[j] + drop[j] - 2 * v) / h).toBeLessThan(0.003),
  );
  const finish = state.reloadUntil;
  const carry = (gun.carry = new HandgunCarry());
  const velocity = new Vector3(0, 0, -4);
  carry.advance(velocity, 1 / 60, 1.7);
  for (let i = 2; i < Math.round(finish * 60); i++) {
    const t = i / 60;
    advanceWeapon(state, "kestrel", t, false, false);
    carry.advance(velocity, 1 / 60, 1.7);
  }
  carry.sprint.goal = 1;
  const left = sample(finish - 1 / 60, 1 / 60 - h);
  const center = sample(finish - 1 / 60, 1 / 60);
  carry.advance(velocity, 1 / 60, 1.7);
  advanceWeapon(state, "kestrel", finish, false, false);
  const right = sample(finish, h);
  center.forEach((v, j) => {
    expect(sample(finish)[j]).toBeCloseTo(v, 8);
    expect(Math.abs(left[j] + right[j] - 2 * v) / h).toBeLessThan(0.003);
  });
});
