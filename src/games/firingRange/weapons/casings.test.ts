import RAPIER from "@dimforge/rapier3d-compat";
import {
  PerspectiveCamera,
  InstancedMesh,
  Matrix4,
  Vector3,
  Ray,
  Line3,
  Texture,
} from "three";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { kestrel } from "@/assets/models/sceneModels";
import { SWING } from "@/gameplay/equipment/revolver";
import { kestrelRig } from "./kestrel";
import { kestrelFinish } from "./kestrelFinish";
import { GRAVITY } from "@/constants/physics";
import { rooms } from "@/world/summit/layout";
import { BrassMotion, maxSpin, releaseAge } from "./brassMotion";
import { casingCapacity, Casings } from "./casings";

let world: RAPIER.World;
beforeAll(async () => {
  await RAPIER.init();
});
beforeEach(() => {
  world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  const range = rooms.find((room) => room.zone === "range")!;
  for (const {
    center,
    size: [x, y, z],
  } of range.colliders)
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2).setTranslation(...center),
    );
  world.step();
});
afterEach(() => world.free());

function drop(direction: Vector3, fps = 120) {
  const sim = new Casings(world, RAPIER.Ray);
  const contacts: {
    at: number;
    point: number[];
    speed: number;
    pitch: number;
  }[] = [];
  sim.eject("peer:1", 0, "dragon", new Vector3(6, 1.5, -56), direction);
  for (let frame = 0; frame < fps * 2; frame++) {
    const at = frame / fps;
    sim.advance(at, (point, speed, pitch) =>
      contacts.push({ at, point, speed, pitch }),
    );
  }
  return contacts;
}

it("ejects to the shooter's right and rings on successive range floor contacts", () => {
  const ahead = new Vector3(0, 0, -260);
  const drops = drop(ahead);
  expect(drops.length).toBe(3);
  expect(drops[0].point[0]).toBeGreaterThan(7);
  expect(drops[0].point[1]).toBeCloseTo(0, 1);
  expect(drops[0].at).toBeGreaterThan(0.5);
  expect(drops[0].pitch).toBeGreaterThan(1.2);
  expect(drops[1].point[0]).toBeGreaterThan(drops[0].point[0]);
  expect(drops[1].speed).toBeLessThan(drops[0].speed);
  expect(drops[2].speed).toBeLessThan(drops[1].speed);
  expect(drop(ahead, 30).map((hit) => hit.point)).toEqual(
    drops.map((hit) => hit.point),
  );
  expect(drop(new Vector3(0, 0, 260))[0].point[0]).toBeLessThan(5);
  expect(drop(new Vector3(260, 0, 0))[0].point[2]).toBeGreaterThan(-55);
});

it("hits a raised surface before the floor and deflects off a wall", () => {
  const ahead = new Vector3(0, 0, -260);
  const floorTime = drop(ahead)[0].at;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(3, 0.05, 3).setTranslation(6, 0.95, -56),
  );
  world.step();
  const [bench] = drop(ahead);
  expect(bench.point[1]).toBeCloseTo(1, 1);
  expect(bench.at).toBeLessThan(floorTime);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.05, 2, 3).setTranslation(6.65, 2, -56),
  );
  world.step();
  const [wall, next] = drop(ahead);
  expect(wall.point[0]).toBeCloseTo(6.6, 1);
  expect(wall.at).toBeLessThan(bench.at);
  expect(next.point[0]).toBeLessThan(wall.point[0]);
});

it("keeps the same pistol trajectory and clinks across render rates and delayed delivery", () => {
  function replay(fps: number, delay: number) {
    const sim = new Casings(world, RAPIER.Ray);
    const mesh = new InstancedMesh(undefined, undefined, casingCapacity);
    const contacts: number[][] = [];
    const poses: number[][] = [];
    const matrix = new Matrix4();
    sim.eject(
      "roll",
      0,
      "falcon9",
      new Vector3(6, 1.5, -56),
      new Vector3(0, 0, -180),
      [0, 1, 0],
    );
    for (let frame = Math.ceil(delay * fps); frame <= 2 * fps; frame++) {
      sim.advance(
        frame / fps,
        (point, speed) => contacts.push([...point, speed]),
        mesh,
      );
      if (frame > 0 && frame % (fps / 6) === 0) {
        mesh.getMatrixAt(0, matrix);
        poses.push(matrix.toArray());
      }
    }
    return { contacts, poses };
  }
  const slow = replay(30, 0);
  // Rolled 90 degrees, the port faces up and the gun's top faces -X.
  expect(slow.poses[0][12]).toBeLessThan(6);
  expect(slow.poses[0][13]).toBeGreaterThan(1.6);
  expect(slow.contacts).toHaveLength(3);
  expect(replay(144, 0.1)).toEqual(slow);
});

// Conservative capsules include the full rim radius over the whole axis.
function gap(a: Line3, b: Line3) {
  const ray = new Ray(a.start, a.delta(new Vector3()).normalize());
  const closest = new Vector3();
  const sq = ray.distanceSqToSegment(b.start, b.end, closest);
  return (
    (a.start.distanceToSquared(closest) <= a.distanceSq()
      ? Math.sqrt(sq)
      : b.closestPointToPoint(a.end, true, closest).distanceTo(a.end)) -
    2 * 0.00653
  );
}

it("keeps adjacent Kestrel cases separate through the punch and first free tumble", () => {
  const brass = new InstancedMesh(kestrel.Case, undefined, casingCapacity);
  const matrix = new Matrix4();
  const cases = Array.from({ length: 6 }, () => new Line3());
  let minimum = Infinity;
  for (let n = 1; n <= 6; n++)
    for (let seed = 0; seed < 24; seed++) {
      const sim = new Casings(world, RAPIER.Ray);
      for (let i = 1; i <= n; i++)
        sim.eject(
          "range:" + seed + "-" + i,
          0,
          "kestrel",
          new Vector3(6, 1.5, -56),
          new Vector3(0, 0, -1),
          [1, 0, 0],
          undefined,
          -i,
        );
      for (let frame = 0; frame <= 48; frame++) {
        sim.advance(frame / 240, () => {}, undefined, brass);
        for (let i = 0; i < n; i++) {
          brass.getMatrixAt(i, matrix);
          const axis = cases[i];
          axis.start.setFromMatrixPosition(matrix);
          axis.end.set(0, 0, -0.03264).applyMatrix4(matrix);
          for (let j = 0; j < i; j++)
            minimum = Math.min(minimum, gap(axis, cases[j]));
        }
      }
    }
  brass.dispose();
  expect(minimum * 1000).toBeGreaterThan(1.37);
});

// Check the flight in the *drawn* gun's coordinates. The same rigid
// transform applies to every chamber even under an abrupt turn.
it.each([30, 60, 144, 240])(
  "clears the swinging gun, live rims and incoming loader at %i Hz",
  (fps) => {
    const maps = [new Texture(), new Texture(), new Texture()] as const;
    const rig = kestrelRig(kestrelFinish(...maps));
    const brass = new InstancedMesh(
      kestrel.Case,
      rig.drum.material,
      casingCapacity,
    );
    const axes = Array.from({ length: 6 }, () => new Line3());
    const inv = new Matrix4(),
      matrix = new Matrix4(),
      expected = new Vector3();
    const round = new Line3();
    let pair = Infinity,
      live = Infinity,
      body = Infinity,
      drum = Infinity,
      alignment = 0;
    for (let head = 0; head < 6; head++)
      for (let n = 1; n <= 6; n++)
        for (let seed = 0; seed < 8; seed++) {
          const sim = new Casings(world, RAPIER.Ray);
          const velocity: [number, number, number] = [
            seed & 1 ? 5 : 0,
            seed & 2 ? 4 : 0,
            seed & 4 ? -8 : 0,
          ];
          const data = {
            ammo: 6 - n,
            spent: n,
            chamber: head,
            swingPhase: "eject",
            swingAt: 1,
          };
          for (let frame = 0; frame <= fps * 0.45; frame++) {
            const t = frame / fps;
            const now = 1 + SWING.eject + t;
            rig.group.position.fromArray(velocity).multiplyScalar(t);
            rig.group.position.y +=
              10 + (velocity[1] ? (GRAVITY * t * t) / 2 : 0);
            rig.group.rotation.set(
              1.55 * Math.sin(13 * t + seed),
              seed * 4 * t,
              Math.cos(21 * t + head),
            );
            if (t >= SWING.extraction - SWING.eject) {
              data.swingAt = 1 + SWING.extraction;
              data.swingPhase = data.ammo ? "single" : "loader";
            }
            rig.update(rig.group.position, false, true, 1, now, data);
            rig.group.updateMatrixWorld();
            inv.copy(rig.group.matrixWorld).invert();
            if (!frame) {
              for (let i = 1; i <= n; i++)
                sim.eject(
                  [head, n, seed, i].join(":"),
                  0,
                  "kestrel",
                  rig.group.position,
                  new Vector3(0, 0, -1).applyQuaternion(rig.group.quaternion),
                  new Vector3(1, 0, 0)
                    .applyQuaternion(rig.group.quaternion)
                    .toArray(),
                  velocity,
                  -i,
                  rig.ejector,
                );
            }
            sim.advance(t, () => {}, undefined, brass);
            if (brass.count !== n) throw new Error("lost an ejected case");
            for (let i = 0; i < n; i++) {
              brass.getMatrixAt(i, matrix);
              matrix.premultiply(inv);
              const axis = axes[i];
              axis.start.setFromMatrixPosition(matrix);
              axis.end.set(0, 0, -0.03264).applyMatrix4(matrix);
              if (t < releaseAge) {
                for (let j = 0; j < i; j++)
                  pair = Math.min(pair, gap(axis, axes[j]));
                // The barrel, frame and grip are to the right of this
                // cylinder. The moulded palm swell starts below -45 mm.
                const x = Math.max(axis.start.x, axis.end.x) + 0.00653;
                const limit =
                  Math.min(axis.start.y, axis.end.y) < -0.03847
                    ? -0.02149
                    : -0.0174;
                body = Math.min(body, limit - x);
                if (t < 0.018) {
                  const theta = ((i - n) * Math.PI) / 3 - rig.crane.rotation.z;
                  expected.copy(rig.drum.position);
                  expected.x += 0.01445 * Math.sin(theta);
                  expected.y += 0.01445 * Math.cos(theta);
                  expected.z += 0.0355 + 0.84 * t;
                  alignment = Math.max(
                    alignment,
                    axis.start.distanceTo(expected),
                  );
                  expected.z -= 0.03264;
                  alignment = Math.max(
                    alignment,
                    axis.end.distanceTo(expected),
                  );
                } else {
                  const z =
                    Math.min(axis.start.z, axis.end.z) -
                    0.00653 *
                      Math.hypot(matrix.elements[2], matrix.elements[6]);
                  drum = Math.min(drum, z - rig.extractor.position.z - 0.00187);
                }
              }
              for (const r of rig.rounds) {
                if (!r.visible) continue;
                round.start.copy(r.position);
                round.end.copy(r.position);
                round.end.z -= 0.04089;
                live = Math.min(live, gap(axis, round));
              }
            }
          }
        }
    expect(alignment).toBeLessThan(2e-6);
    expect(pair).toBeGreaterThan(0.00137);
    expect(live).toBeGreaterThan(0);
    expect(body).toBeGreaterThan(0);
    expect(drum).toBeGreaterThan(0);
    brass.dispose();
    rig.dispose();
    maps.forEach((m) => m.dispose());
  },
);

it("bounds a one-tick flick and discards history across warps, missed ticks and changes of holder", () => {
  const camera = new PerspectiveCamera();
  const motion = new BrassMotion();
  const arm = new Vector3(0, 0, -0.38);
  const body = new Vector3(1, 0, 0);
  const sample = (tick: number) =>
    motion.at(tick, camera, arm, camera.quaternion, body, "dragon");
  for (let i = 0; i < 4; i++) motion.record(i, camera, arm, camera.quaternion);
  camera.rotation.y = Math.PI;
  const snap = sample(4);
  expect(new Vector3(...snap.angularVelocity).length()).toBeCloseTo(maxSpin);
  expect(
    new Vector3(...snap.shooterVelocity).distanceTo(body),
  ).toBeLessThanOrEqual(6);
  const reset = { angularVelocity: [0, 0, 0], shooterVelocity: body.toArray() };
  expect(sample(10)).toEqual(reset);
  camera.position.x = 20;
  expect(sample(4)).toEqual(reset);
  camera.position.x = 0;
  motion.reset();
  expect(sample(4)).toEqual(reset);
});

it("picks up a steered and rolled gun even with the eye held still", () => {
  const camera = new PerspectiveCamera();
  const motion = new BrassMotion();
  const position = new Vector3(0.1, -0.2, -0.4);
  const rotation = camera.quaternion.clone();
  const roll = 1.5;
  for (let i = -4; i < 0; i++) {
    rotation.setFromAxisAngle(new Vector3(0, 0, 1), (roll * i) / 60);
    motion.record(i, camera, position, rotation);
  }
  const carry = motion.at(
    0,
    camera,
    position,
    rotation.identity(),
    new Vector3(),
    "b36",
  );
  expect(carry.angularVelocity[2]).toBeCloseTo(roll, 7);
  expect(carry.shooterVelocity[0]).toBeCloseTo(-0.035 * roll, 7);
  expect(carry.shooterVelocity[1]).toBeCloseTo(0.009 * roll, 7);
});
