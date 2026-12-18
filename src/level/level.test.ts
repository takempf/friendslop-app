import RAPIER from "@dimforge/rapier3d-compat";
import { Box3, Matrix4, RectAreaLight, Vector3 } from "three";
import { beforeAll, afterAll, it, expect } from "vitest";
import { createTrial, targetAt, inFiringBay } from "@/games/firingRange/trials";
import {
  LANES,
  RANGE,
  TARGETS,
  TARGET_RADIUS,
  CONSOLE_Z,
  CONSOLE_WALL,
  trialButton,
} from "@/constants/range";
import { EQUIPMENT } from "@/gameplay/equipment";
import { atriumSpawn, rooms, type Point } from "./layout";
import {
  BOARD_Y,
  COURT,
  HOOPS,
  RESET_BUTTON_POS,
} from "@/constants/basketball";
import { courtHeight } from "./court";
import { createPanelLights } from "./panelLights";
import { gates } from "./fixtures";
import { plates } from "./plates";
import { batchRoom } from "./geometry";
import { createLandscape, WATER_Y } from "./terrain";
import { Daylight, DAY_MS } from "./Daylight";

let world: RAPIER.World;
beforeAll(async () => {
  await RAPIER.init();
  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  for (const room of rooms)
    for (const {
      center,
      size: [x, y, z],
      plate,
    } of room.colliders)
      world.createCollider(
        (plate
          ? RAPIER.ColliderDesc.cylinder(z / 2, x / 2).setRotation({
              x: Math.SQRT1_2,
              y: 0,
              z: 0,
              w: Math.SQRT1_2,
            })
          : RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2)
        ).setTranslation(...center),
      );
  world.step();
});
afterAll(() => world.free());

function ray(start: Point, end: Point) {
  const origin = new Vector3(...start);
  const direction = new Vector3(...end).sub(origin);
  const distance = direction.length();
  return world.castRay(
    new RAPIER.Ray(origin, direction.normalize()),
    distance,
    true,
  );
}

function walk(...points: Point[]) {
  const body = new RAPIER.Capsule(0.5, 0.5);
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  for (let i = 1; i < points.length; i++) {
    const origin = new Vector3(...points[i - 1]);
    const delta = new Vector3(...points[i]).sub(origin);
    const obstacle = world.castShape(origin, rotation, delta, body, 0, 1, true);
    expect(
      obstacle?.collider.translation() ?? null,
      `walk from ${points[i - 1]} to ${points[i]}`,
    ).toBeNull();
    for (let step = 0; step <= 10; step++) {
      const p = origin.clone().addScaledVector(delta, step / 10);
      expect(ray([p.x, p.y, p.z], [p.x, -1, p.z])?.timeOfImpact).toBeCloseTo(
        p.y,
        3,
      );
    }
  }
}

it("gives all eight arrival slots clear approaches to both activities", () => {
  for (let id = 0; id < 8; id++) {
    const { position, yaw } = atriumSpawn(id);
    const [x, , z] = position;
    const eye: Point = [x, 1.83, z];
    for (const gate of Object.values(gates)) {
      const door: Point = [gate.center[0], 1.8, gate.center[2]];
      expect(ray(eye, door)).toBeNull();
      const forward = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const dir = new Vector3(...door).sub(new Vector3(...eye));
      expect(forward.dot(dir)).toBeGreaterThan(0);
      // Both destinations are ahead, one on either side of the player.
      expect(Math.sign(forward.cross(dir).y)).toBe(
        gate === gates.court ? 1 : -1,
      );
    }
    walk(position, [COURT.x, 1.04, COURT.entryZ], [COURT.x, 1.04, COURT.z]);
    walk(
      position,
      [RANGE.x, 1.04, RANGE.entrance],
      [RANGE.x, 1.04, RANGE.firingLine + 3],
    );
  }
});
it("avoids spawning a late joiner inside peers occupying the preferred slots", () => {
  const peers = Array.from({ length: 7 }, (_, i) => atriumSpawn(i));
  expect(atriumSpawn(8, peers)).toEqual(atriumSpawn(7));
});
it("opens all three booths onto two targets and contains each shot at the new backstop", () => {
  const room = rooms.find((r) => r.zone === "range")!;
  expect(room.floor.size).toEqual([28, 0.5, 72]);
  for (const [i, { lane }] of TARGETS.entries()) {
    const target = targetAt(i, undefined, 0).point;
    const x = LANES[lane];
    const firingPoint: Point = [x, 1.04, RANGE.firingLine + 1.4];
    walk(
      [RANGE.x, 1.04, RANGE.firingLine + 3],
      [x, 1.04, RANGE.firingLine + 3],
      firingPoint,
    );
    expect(inFiringBay(new Vector3(...firingPoint))).toBe(true);
    expect(ray([x, 1.83, firingPoint[2]], target.toArray())).toBeNull();
    expect(
      ray([target.x, 1.83, firingPoint[2]], [target.x, 1.83, RANGE.back - 1])
        ?.timeOfImpact,
    ).toBeCloseTo(firingPoint[2] - RANGE.back - 0.8, 3);
  }
  for (const id of [16, 17, 18, 19, 20, 21]) {
    const [x, y, z] = EQUIPMENT[id].spawn;
    expect(ray([x, y, z], [x, -1, z])?.timeOfImpact).toBeCloseTo(y - 0.91);
  }
});
it("lets a player walk to and use all three trial buttons with a weapon", () => {
  const eye: Point = [CONSOLE_WALL + 2.6, 1.83, CONSOLE_Z];
  walk(
    [RANGE.x, 1.04, RANGE.entrance - 2],
    [eye[0], 1.04, RANGE.entrance - 2],
    [eye[0], 1.04, eye[2]],
  );
  for (let i = 0; i < 3; i++) {
    const button = trialButton(i);
    expect(new Vector3(...eye).distanceTo(new Vector3(...button))).toBeLessThan(
      2.5,
    );
    expect(ray(eye, button)).toBeNull();
  }
});
it("keeps moving targets clear of the practice plate stands for a full gold trial", () => {
  const trial = createTrial(1, "Tester", "dragon", "gold", 0);
  for (const [index, { lane }] of TARGETS.entries()) {
    const origin: Point = [LANES[lane], 1.83, RANGE.firingLine + 1.4];
    for (let t = trial.start; t < trial.end; t += 0.1) {
      const { point, angle } = targetAt(index, trial, t);
      // Check both edges of a rotating target as well as its centre.
      for (const edge of [-TARGET_RADIUS, 0, TARGET_RADIUS]) {
        const p: Point = [
          point.x + edge * Math.cos(angle),
          point.y,
          point.z - edge * Math.sin(angle),
        ];
        const obstacle = ray(origin, p);
        if (obstacle)
          throw Error(
            `Lane ${lane} blocked at ${t}s by ${JSON.stringify(obstacle.collider.translation())}`,
          );
      }
    }
  }
});

it("lets a player hit each ceramic face from the playing area", () => {
  const eye: Point = [RANGE.x, 1.83, RANGE.firingLine + 1.4];
  for (const { face } of plates) {
    const distance = new Vector3(...eye).distanceTo(new Vector3(...face));
    const end = new Vector3(...face).lerp(new Vector3(...eye), -0.03);
    expect(ray(eye, end.toArray())?.timeOfImpact).toBeCloseTo(distance, 3);
  }
});

const court = rooms.find(({ zone }) => zone === "court")!;
it("centers the sideline entrance and leaves four metres of uninterrupted maple on all sides", () => {
  const { x, z, halfLength, halfWidth, entryZ } = COURT;
  const wood = court.pieces.filter((piece) => piece.finish === "court");
  expect(wood).toEqual([{ finish: "court", ...court.floor }]);
  expect(court.floor.center).toEqual([x, -0.25, z]);
  expect(court.floor.size[0]).toBeCloseTo(94 * 0.3048 + 8);
  expect(court.floor.size[2]).toBeCloseTo(50 * 0.3048 + 8);
  expect(gates.court.center[0]).toBe(x);
  expect(z - entryZ).toBeCloseTo(halfWidth);
  expect(ray([x, 1.8, z], [x, 1.8, entryZ - 2])).toBeNull();
  for (const s of [-1, 1]) {
    const jambX = x + s * (gates.court.width / 2 + 0.5);
    expect(
      ray([jambX, 1.8, z], [jambX, 1.8, entryZ - 2])?.timeOfImpact,
    ).toBeCloseTo(halfWidth);
  }
  expect(ray([x, 8, z], [x, 8, entryZ - 2])?.timeOfImpact).toBeCloseTo(
    halfWidth,
  );
  // Follow each boundary, close to the walls and just outside the paint.
  for (const inset of [0.6, 3.4]) {
    const dx = halfLength - inset,
      dz = halfWidth - inset;
    walk(
      [x - dx, 1.04, z - dz],
      [x + dx, 1.04, z - dz],
      [x + dx, 1.04, z + dz],
      [x - dx, 1.04, z + dz],
      [x - dx, 1.04, z - dz],
    );
  }
});

it("leaves the planter location clear and both concrete ends solid with one arm each", () => {
  walk([10, 1.04, -18], [10, 1.04, -12]);
  for (const { end, faceX } of HOOPS) {
    const wall = COURT.x + end * COURT.halfLength;
    for (const [offset, y] of [
      [-8.64, 2.36],
      [0.62, BOARD_Y],
      [0, 7],
      [0, 1],
    ]) {
      const z = COURT.z + offset;
      expect(
        ray([COURT.x, y, z], [wall + end, y, z])?.timeOfImpact,
      ).toBeCloseTo(COURT.halfLength);
    }
    expect(
      ray([faceX + end, BOARD_Y, COURT.z], [wall, BOARD_Y, COURT.z])
        ?.timeOfImpact,
    ).toBe(0);
  }
});

it("supports all eight balls within reach on either side of the door", () => {
  for (const item of Object.values(EQUIPMENT)) {
    if (item.kind !== "basketball") continue;
    const [x, y, z] = item.spawn;
    expect(ray([x, y, z], [x, -1, z])?.timeOfImpact).toBeCloseTo(0.12);
    expect(ray([x, 1.83, COURT.entryZ + 1.3], [x, y, z])).toBeNull();
    expect(Math.abs(x - COURT.x)).toBeGreaterThan(gates.court.width / 2);
    expect(z).toBeLessThan(COURT.entryZ);
  }
});

it("keeps glass on the sidelines with slim clips every two metres", () => {
  const clips = court.pieces.filter((piece) => "clip" in piece);
  const glass = court.pieces.filter((piece) => "bays" in piece);
  expect(glass).toHaveLength(3);
  for (const {
    center: [x, , z],
    size: [span, , thickness],
    bays,
  } of glass) {
    const side = Math.sign(z - COURT.z);
    const face = z - (side * thickness) / 2;
    expect(Math.abs(face - COURT.z)).toBeCloseTo(COURT.halfWidth);
    for (let i = 1; i < bays; i++) {
      const seamX = x - span / 2 + (span * i) / bays;
      const seam = clips.filter(
        ({ center }) =>
          Math.abs(center[0] - seamX) < 1e-5 &&
          Math.sign(center[2] - COURT.z) === side,
      );
      expect(seam.map(({ center }) => center[1])).toEqual([1, 3, 5, 7, 9, 11]);
      for (const {
        center: [, , u],
        size: [, height, depth],
      } of seam) {
        expect(u + (side * depth) / 2).toBeCloseTo(face, 5);
        expect(Math.max(depth, height)).toBeLessThanOrEqual(0.0254);
      }
    }
    for (const y of [0.3, 1.8, 5, 9, 11])
      expect(ray([x, y, COURT.z], [x, y, z + side])?.timeOfImpact).toBeCloseTo(
        COURT.halfWidth,
      );
  }
  expect(ray([6, 1.8, -21], [16, 1.8, -21])?.timeOfImpact).toBeCloseTo(7.95);
});

it("aligns downward area lights with the faces of each bank of ceiling panels", () => {
  const { group, update } = createPanelLights();
  expect(group.children).toHaveLength(6);
  for (const room of rooms) {
    expect(room.diffusers).toHaveLength(
      { court: 4, atrium: 2, range: 12 }[room.zone],
    );
    for (const {
      center: [x, y, z],
      size: [w, , d],
    } of room.diffusers) {
      update(z);
      const light = group.children.find(
        (l) => l.position.x === x && l.position.z === z,
      );
      if (!(light instanceof RectAreaLight))
        throw Error("No area light at fixture");
      expect(light.intensity).toBeGreaterThan(0);
      expect(
        new Vector3(0, 0, -1).applyQuaternion(light.quaternion).y,
      ).toBeCloseTo(-1);
      const faces = new Box3();
      for (const piece of room.pieces) {
        if (piece.finish !== "cool" || !("center" in piece)) continue;
        const [u, v, s] = piece.center,
          [a, b, c] = piece.size;
        if (
          Math.abs(v - y) > 0.1 ||
          Math.abs(u - x) > w / 2 ||
          Math.abs(s - z) > d / 2
        )
          continue;
        faces.expandByPoint(new Vector3(u - a / 2, v - b / 2, s - c / 2));
        faces.expandByPoint(new Vector3(u + a / 2, v - b / 2, s + c / 2));
      }
      expect(
        faces.getCenter(new Vector3()).distanceTo(light.position),
      ).toBeCloseTo(0);
      expect(faces.max.x - faces.min.x).toBeCloseTo(light.width);
      expect(faces.max.z - faces.min.z).toBeCloseTo(light.height);
    }
  }
});

it("keeps the concrete ceiling and all four light banks solid", () => {
  const { x, z } = COURT;
  expect(ray([x, 1, z], [x, 13, z])?.timeOfImpact).toBeCloseTo(courtHeight - 1);
  for (const u of [x - 8.25, x + 8.25])
    for (const v of [z - 5.25, z + 5.25])
      expect(ray([u, 1, v], [u, 13, v])?.timeOfImpact).toBeCloseTo(
        courtHeight - 1.06,
      );
  expect(ray([6, 1, -18], [6, 12, -18])?.timeOfImpact).toBeCloseTo(8.94);
});

it("keeps reset reachable and flutes both inward-facing walls in one concrete mesh", () => {
  const { x, y, z } = RESET_BUTTON_POS;
  walk([COURT.x, 1.04, COURT.z], [x - 1.4, 1.04, z]);
  expect(ray([x - 1.4, 1.83, z], [x, y, z])).toBeNull();
  const meshes = batchRoom(court);
  const { position, color, normal } = meshes.find(
    (m) => m.finish === "concrete",
  )!.geometry.attributes;
  for (const { end } of HOOPS) {
    let crest = 0,
      groove = 0;
    for (let i = 0; i < position.count; i++) {
      if (
        Math.abs(position.getZ(i) - COURT.z) > 2.5 ||
        Math.abs(position.getY(i) - 7.6) > 1 ||
        normal.getX(i) * end >= 0
      )
        continue;
      const depth = end * (position.getX(i) - COURT.x) - COURT.halfLength;
      if (Math.abs(depth) < 0.001 && color.getX(i) > 0.95) crest++;
      if (depth > 0.08 && depth < 0.1 && color.getX(i) < 0.65) groove++;
    }
    expect(crest).toBeGreaterThan(24);
    expect(groove).toBeGreaterThan(24);
  }
  meshes.forEach(({ geometry }) => geometry.dispose());
});

it("merges room details by finish and keeps every vertex finite", () => {
  for (const room of rooms) {
    const batches = batchRoom(room);
    expect(batches.length).toBe(new Set(room.pieces.map((p) => p.finish)).size);
    for (const { finish, geometry } of batches) {
      if (!["glass", "cool", "warm"].includes(finish)) {
        expect(geometry.attributes.spill.count).toBe(
          geometry.attributes.position.count,
        );
      }
      for (const { array } of Object.values(geometry.attributes))
        expect(array.every(Number.isFinite)).toBe(true);
      expect(geometry.boundingSphere!.radius).toBeGreaterThan(0);
      geometry.dispose();
    }
  }
});
it("bakes distinct light spill into the white atrium floor by each gate", () => {
  const meshes = batchRoom(rooms.find(({ zone }) => zone === "atrium")!);
  const { position, spill } = meshes.find(({ finish }) => finish === "tile")!
    .geometry.attributes;
  const near = (x: number, z: number) => {
    const p = new Vector3(x, 0, z);
    let closest = Infinity,
      index = 0;
    for (let i = 0; i < position.count; i++) {
      const d = new Vector3()
        .fromBufferAttribute(position, i)
        .distanceToSquared(p);
      if (d < closest) {
        index = i;
        closest = d;
      }
    }
    return new Vector3().fromBufferAttribute(spill, index);
  };
  const court = near(COURT.x, COURT.entryZ),
    range = near(RANGE.x, RANGE.entrance),
    center = near(6, -20);
  expect(court.x).toBeGreaterThan(court.z * 2);
  expect(range.z).toBeGreaterThan(range.x * 2);
  expect(center.x).toBeLessThan(court.x);
  expect(center.z).toBeLessThan(range.z);
  meshes.forEach(({ geometry }) => geometry.dispose());
});

it("places the valley below the summit and the forest outside the shell", () => {
  const view = createLandscape();
  const position = view.terrain.attributes.position;
  let below = 0,
    nearestPeak = Infinity,
    farthest = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    if (y < WATER_Y) below++;
    const distance = Math.hypot(x - 6, z + 16);
    if (y > 8) nearestPeak = Math.min(nearestPeak, distance);
    farthest = Math.max(farthest, Math.hypot(distance, y));
    if (
      y >= 0 &&
      rooms.some(
        ({ floor: { center, size } }) =>
          Math.abs(x - center[0]) <= size[0] / 2 &&
          Math.abs(z - center[2]) <= size[2] / 2,
      )
    )
      throw Error("Terrain intersects building");
  }
  expect(below).toBeGreaterThan(0);
  expect(nearestPeak).toBeGreaterThan(800);
  expect(nearestPeak).toBeLessThan(1100);
  expect(farthest).toBeGreaterThan(1500);
  // Include the view from the opposite end of any room, even when
  // looking directly across the summit. GameCanvas projects this distance.
  const offset = Math.max(
    ...rooms.map(({ floor: { center, size }, ceiling }) =>
      Math.hypot(
        Math.abs(center[0] - 6) + size[0] / 2,
        Math.abs(center[2] + 16) + size[2] / 2,
        ceiling,
      ),
    ),
  );
  expect(farthest + offset).toBeLessThan(2000);
  // Smooth shared normals and a triangle budget that includes all instances.
  const normals = view.terrain.attributes.normal;
  let minUp = 1;
  for (let i = 0; i < normals.count; i++)
    minUp = Math.min(minUp, normals.getY(i));
  expect(minUp).toBeGreaterThan(0);
  expect(view.terrain.index!.count).toBeGreaterThan(position.count * 5);
  const triangles = view.forest.reduce(
    (n, trees) => n + (trees.count * trees.geometry.index!.count) / 3,
    view.terrain.index!.count / 3,
  );
  expect(triangles).toBeLessThan(110000);
  expect(view.forest.length).toBeLessThanOrEqual(9);
  expect(view.forest.length).toBeGreaterThanOrEqual(7);
  const transform = new Matrix4();
  const farTrees: number[] = [];
  for (const trees of view.forest)
    for (let i = 0; i < trees.count; i++) {
      trees.getMatrixAt(i, transform);
      const [x, , z] = transform.elements.slice(12);
      const distance = Math.hypot(x - 6, z + 16);
      if (distance > 300) farTrees.push(distance);
      if (
        rooms.some(
          ({ floor: { center, size } }) =>
            Math.abs(x - center[0]) < size[0] / 2 &&
            Math.abs(z - center[2]) < size[2] / 2,
        )
      )
        throw Error("Tree intersects building");
    }
  // The opposite wooded ridge should be about a kilometre from the summit.
  expect(farTrees.length).toBeGreaterThan(300);
  expect(Math.min(...farTrees)).toBeGreaterThan(900);
  expect(Math.max(...farTrees)).toBeLessThan(1100);
  view.dispose();
});
it("repeats the same solar orbit and fog for late joins while preserving indoor fill at night", () => {
  const sky = new Daylight(),
    late = new Daylight();
  sky.update(DAY_MS / 4);
  const noon = sky.ambient;
  const haze = sky.fog.color.clone();
  const density = sky.fog.density;
  expect(density).toBeGreaterThan(0);
  expect(sky.sun.y).toBeGreaterThan(0);
  sky.update((3 * DAY_MS) / 4);
  expect(sky.sun.y).toBeLessThan(0);
  expect(sky.lightDirection.y).toBeGreaterThan(0);
  expect(sky.ambient).toBeGreaterThan(0);
  expect(sky.ambient).toBeLessThan(noon);
  expect(sky.fog.color.equals(haze)).toBe(false);
  expect(sky.fog.density).toBe(density);
  late.update((3 * DAY_MS) / 4 + 53 * DAY_MS);
  expect(late.sun.equals(sky.sun)).toBe(true);
  expect(late.uniforms.horizon.value.equals(sky.fog.color)).toBe(true);
});

it("tracks the illuminated moon at night and repeats moon and wind together", () => {
  const sky = new Daylight();
  const night = 0.75 * DAY_MS;
  sky.update(night);
  const moon = sky.moon.clone();
  const phase = sky.uniforms.skyTime.value.y;
  expect(moon.length()).toBeCloseTo(1);
  expect(moon.dot(sky.sun)).toBeLessThan(-0.9);
  expect(sky.lightDirection.equals(moon)).toBe(true);
  const intensity = sky.intensity;
  sky.update(night + 6 * DAY_MS);
  expect(sky.moon.dot(sky.sun)).toBeGreaterThan(0.9);
  expect(sky.intensity).toBeLessThan(intensity);
  sky.update(night + 12 * DAY_MS);
  expect(sky.moon.distanceTo(moon)).toBeCloseTo(0);
  expect(sky.uniforms.skyTime.value.y).toBe(phase);
});
