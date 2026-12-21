import RAPIER from "@dimforge/rapier3d-compat";
import { InstancedMesh, Matrix4, Vector3 } from "three";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { GRAVITY } from "@/constants/physics";
import { rooms } from "@/world/summit/layout";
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
