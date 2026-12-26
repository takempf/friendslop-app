import RAPIER from "@dimforge/rapier3d-compat";
import {
  Box3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  RectAreaLight,
  Vector3,
} from "three";
import { beforeAll, afterAll, it, expect } from "vitest";
import {
  createTrial,
  targetAt,
  inFiringBay,
} from "@/games/firingRange/trials/trials";
import {
  RANGE_MODES,
  RANGE,
  TARGETS,
  TARGET_RADIUS,
  RANGE_DESK,
} from "@/constants/range";
import {
  DROP_RESET,
  inLab,
  LAB,
  PEGS,
  pegCenters,
  POOL,
} from "@/constants/lab";
import { EQUIPMENT, LAB_GUNS } from "@/gameplay/equipment/equipment";
import { atriumSpawn, rooms, type Point } from "./layout";
import {
  BALL_RADIUS,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BOARD_THICKNESS,
  SCREEN_THICKNESS,
  BOARD_Y,
  COURT,
  HOOPS,
  RACK_CENTERS,
  RACK_DEPTH,
  RACK_DIVOT_DEPTH,
  RACK_HEIGHT,
  RACK_LINTEL,
  RACK_WIDTH,
  RACK_Z,
  SCOREBOARDS,
  GOAL_BAY,
  RESET_BUTTON_SIZE,
} from "@/constants/basketball";
import { courtHeight } from "./fixtures/court";
import { createRoomLights } from "./lighting/roomLights";
import { createPanelLights } from "./lighting/panelLights";
import { gates, rangeBase, rangePanel, rangeStrip } from "./fixtures/fixtures";
import { batchRoom, surfaceQuery } from "./architecture/geometry";
import { bakeSpill } from "./lighting/lighting";
import { createLandscape, WATER_Y } from "@/world/environment/terrain/terrain";
import { gameCamera } from "@/app/camera";
import { Weather } from "@/world/environment/weather/Weather";
import { Daylight, DAY_MS } from "@/world/environment/sky/Daylight";

let world: RAPIER.World;
beforeAll(async () => {
  await RAPIER.init();
  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  for (const room of rooms) {
    for (const { vertices, indices, restitution } of room.meshColliders)
      world.createCollider(
        RAPIER.ColliderDesc.trimesh(vertices, indices).setRestitution(
          restitution,
        ),
      );
    for (const {
      center,
      size: [x, y, z],
      restitution,
    } of room.colliders)
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2)
          .setTranslation(...center)
          .setRestitution(restitution),
      );
  }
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

it("supports objects on the lobby seats and center tables while leaving space underneath", () => {
  for (const z of [-13, -27]) {
    for (const offset of [-1.78, -0.86, 0, 0.86, 1.78]) {
      const u = z + offset;
      expect(ray([-0.88, 1, u], [-0.88, 0.1, u])?.timeOfImpact).toBeCloseTo(
        0.53,
        2,
      );
      expect(ray([-0.35, 0.12, u], [-1.4, 0.12, u])).toBeNull();
    }
  }
});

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

it("gives all eight arrival slots clear approaches to all three rooms", () => {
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
      if (gate === gates.lab) continue;
      expect(Math.sign(forward.cross(dir).y)).toBe(
        gate === gates.court ? 1 : -1,
      );
    }
    walk(
      position,
      [-3, 1.04, -20],
      [-10, 1.04, -20],
      [POOL.x + 6, 1.04, -22],
      [POOL.x - 6, 1.04, -22],
    );
    walk(position, [COURT.x, 1.04, COURT.entryZ], [COURT.x, 1.04, COURT.z]);
    walk(
      position,
      [RANGE.x, 1.04, RANGE.entrance],
      [RANGE.x, 1.04, RANGE.firingLine + 3],
    );
  }
});
it("keeps lab equipment and reset within reach and provides two sloping exits from the tank", () => {
  for (const target of [LAB.reset, ...LAB_GUNS.map((g) => g.spawn)]) {
    const eye: Point = [-3.6, 1.83, target[2]];
    expect(new Vector3(...eye).distanceTo(new Vector3(...target))).toBeLessThan(
      2.5,
    );
    expect(ray(eye, target)).toBeNull();
    walk([-3.6, 1.04, LAB.z], [eye[0], 1.04, eye[2]]);
  }
  for (const s of [-1, 1]) {
    for (const t of [0.1, 0.5, 0.9]) {
      const z = POOL.z + s * (POOL.halfZ - 3 * t);
      expect(ray([POOL.x, 1, z], [POOL.x, -2, z])?.timeOfImpact).toBeCloseTo(
        1 - POOL.bottom * t,
        3,
      );
    }
  }
});
it("supports both lab monitors on rounded desks clear of the screen faces", () => {
  for (const [x, y, z] of [LAB.reset, DROP_RESET]) {
    const surface = 0.77;
    for (const offset of [-0.9, 0, 0.9]) {
      const eye: Point = [x + 1.6, 1.83, z + offset];
      expect(ray(eye, [x, y, z + offset])).toBeNull();
      expect(
        ray([x + 0.4, y, z + offset], [x + 0.4, 0, z + offset])?.timeOfImpact,
      ).toBeCloseTo(y - surface, 4);
    }
  }
});

it("seats both open rings on each desk and tilted screen, including their colliders", () => {
  const surface = surfaceQuery(rooms, "all");
  for (const screen of [LAB.reset, DROP_RESET, RANGE_DESK]) {
    const [x, , z] = screen;
    const front = screen === RANGE_DESK;
    const height = front ? RANGE.counterHeight : 0.77;
    const back = new Vector3(
      0,
      -Math.sin(LAB.screenTilt),
      -Math.cos(LAB.screenTilt),
    ).applyAxisAngle(new Vector3(0, 1, 0), front ? 0 : Math.PI / 2);
    for (const offset of [-0.26, 0, 0.26]) {
      const side = front
        ? new Vector3(offset, 0, 0)
        : new Vector3(0, 0, offset);
      const above = new Vector3(x, height + 0.12, z).add(side);
      const down = new Vector3(0, -1, 0);
      const expected = offset === 0 ? 0.12 : 0.12 - 0.052;
      expect(
        surface(new Raycaster(above, down, 0, 0.15))?.distance,
      ).toBeCloseTo(expected, 4);
      expect(
        ray(above.toArray(), above.clone().add(down).toArray())?.timeOfImpact,
      ).toBeCloseTo(expected, 4);

      // The display itself is mounted separately. Probe from its centre plane.
      const start = new Vector3(...screen).add(side);
      const mount = surface(new Raycaster(start, back, 0, 0.1));
      const hit = ray(
        start.toArray(),
        start.clone().addScaledVector(back, 0.1).toArray(),
      );
      if (!offset) {
        expect(mount).toBeUndefined();
        expect(hit).toBeNull();
      } else {
        expect(mount?.distance).toBeCloseTo(SCREEN_THICKNESS / 2, 4);
        expect(hit?.timeOfImpact).toBeCloseTo(SCREEN_THICKNESS / 2, 4);
      }
    }
  }
});

it("opens out beyond the court, with a clear route to the drop station", () => {
  const z = LAB.z + LAB.halfWidth - 1.5;
  expect(inLab({ x: LAB.hall + 1, z })).toBe(false);
  expect(inLab({ x: LAB.hall - 1, z })).toBe(true);
  expect(inLab({ x: RANGE.x - 12, z: RANGE.entrance - 2 })).toBe(false);
  expect(
    ray([LAB.hall - 2, 1, z], [LAB.hall + 2, 1, z])?.timeOfImpact,
  ).toBeCloseTo(1.8);
  const [x, , dropZ] = DROP_RESET;
  walk(
    [POOL.x - 6, 1.04, POOL.z - 2],
    [LAB.back + 6, 1.04, POOL.z - 2],
    [LAB.back + 6, 1.04, dropZ],
    [x + 1.6, 1.04, dropZ],
  );
  expect(ray([x + 1.6, 1.83, dropZ], DROP_RESET)).toBeNull();
});

it("gives each peg a solid projecting tip and an open gap in the row below", () => {
  const from = PEGS.wall + PEGS.length + 1;
  const depth = (y: number, z: number) =>
    ray([from, y, z], [LAB.back, y, z])?.timeOfImpact;
  expect(pegCenters).toHaveLength(94);
  for (const { y, z } of pegCenters) {
    expect(depth(y, z)).toBeCloseTo(1);
    if (y > PEGS.bottom)
      expect(depth(y - PEGS.rise, z)).toBeCloseTo(1 + PEGS.length);
  }
});

it("leaves two metres below the lowest mounts and a walkable path under the entire peg wall", () => {
  expect(PEGS.bottom + PEGS.plateOffset - PEGS.plateHeight / 2).toBeCloseTo(2);
  const x = PEGS.wall + PEGS.length / 2;
  const halfSpan = (PEGS.columns * PEGS.pitch) / 2;
  walk([x, 1.04, LAB.z - halfSpan], [x, 1.04, LAB.z + halfSpan]);
});

it("avoids spawning a late joiner inside peers occupying the preferred slots", () => {
  const peers = Array.from({ length: 7 }, (_, i) => atriumSpawn(i));
  expect(atriumSpawn(8, peers)).toEqual(atriumSpawn(7));
});
it("rounds the exposed obsidian edges at the firing line and supports gear across each top", () => {
  const range = rooms.find((r) => r.zone === "range")!;
  const slabs = range.pieces
    .filter((p) => "center" in p)
    .filter(
      ({ center: [x, y, z] }) =>
        y > 0 &&
        y < 2 &&
        Math.abs(x - RANGE.x) <= 1.5 * RANGE.laneWidth &&
        Math.abs(z - RANGE.firingLine) < 2.1,
    );
  expect(slabs).toHaveLength(3);
  expect(slabs.every((p) => p.finish === "obsidian")).toBe(true);

  const batches = batchRoom(range);
  const stone = new Mesh(
    batches.find((b) => b.finish === "obsidian")!.geometry,
    new MeshBasicMaterial(),
  );
  const radius = 0.035;
  function edge(center: Vector3, normal: Vector3) {
    normal.normalize();
    const probe = new Raycaster(
      center.addScaledVector(normal, 0.1),
      normal.clone().negate(),
    );
    const [hit] = probe.intersectObject(stone);
    expect(hit.distance).toBeCloseTo(0.1 - radius, 4);
    expect(hit.normal?.dot(normal)).toBeCloseTo(1, 4);
  }
  try {
    for (const {
      center: [x, , z],
      size: [w, h, d],
    } of slabs) {
      const divider = d > w;
      expect(h).toBeCloseTo(divider ? 1.6 : 1.1);
      expect(ray([x, 2, z], [x, 0, z])?.timeOfImpact).toBeCloseTo(2 - h);
      for (const s of [-1, 1]) {
        edge(
          new Vector3(x, h - radius, z + s * (d / 2 - radius)),
          new Vector3(0, 1, s),
        );
        if (divider)
          edge(
            new Vector3(x + s * (w / 2 - radius), h - radius, z),
            new Vector3(s, 1, 0),
          );
      }
    }
  } finally {
    stone.material.dispose();
    for (const { geometry } of batches) geometry.dispose();
  }
});

it("opens one central booth onto the practice field and contains each shot at the backstop", () => {
  const room = rooms.find((r) => r.zone === "range")!;
  expect(room.floor.size).toEqual([28, 0.5, 120]);
  expect(RANGE.firingLine - RANGE.back).toBeGreaterThan(100);
  for (const i of TARGETS.keys()) {
    const target = targetAt(i, undefined, 0).point;
    const x = RANGE.x;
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
  for (const id of [16, 17, 18, 19, 20, 21, 26, 27]) {
    const [x, y, z] = EQUIPMENT[id].spawn;
    expect(ray([x, y, z], [x, -1, z])?.timeOfImpact).toBeCloseTo(y - 0.91);
  }
});
it("puts the range terminal on the counter within reach of the central aisle", () => {
  const eye: Point = [RANGE.x, 1.83, RANGE.firingLine + 1.2];
  walk(
    [RANGE.x, 1.04, RANGE.entrance - 2],
    [eye[0], 1.04, eye[2]],
    [RANGE_DESK[0], 1.04, eye[2]],
  );
  expect(ray(eye, RANGE_DESK)).toBeNull();
  expect(
    new Vector3(...eye).distanceTo(new Vector3(...RANGE_DESK)),
  ).toBeLessThan(2.66);
  expect(RANGE_DESK[1] - BOARD_HEIGHT / 2).toBeGreaterThan(RANGE.counterHeight);
  expect(Math.abs(RANGE_DESK[0] - RANGE.x) + BOARD_WIDTH / 2).toBeLessThan(
    RANGE.laneWidth / 2 - 0.16,
  );
});
it("keeps all three courses clear of the counter screen and range fixtures", () => {
  const origin: Point = [RANGE.x, 1.83, RANGE.firingLine + 1.4];
  const screen = world.createCollider(
    RAPIER.ColliderDesc.cuboid(
      BOARD_WIDTH / 2,
      BOARD_HEIGHT / 2,
      SCREEN_THICKNESS / 2,
    )
      .setTranslation(...RANGE_DESK)
      .setRotation({
        x: -Math.sin(LAB.screenTilt / 2),
        y: 0,
        z: 0,
        w: Math.cos(LAB.screenTilt / 2),
      }),
  );
  world.step();
  try {
    for (const [mode, course] of RANGE_MODES.entries()) {
      const trial = createTrial(1, "Tester", "dragon", mode, 0);
      for (const index of course.targets.keys()) {
        for (let t = trial.start; t < trial.start + 12; t += 0.1) {
          const { point, angle } = targetAt(index, trial, t);
          for (const edge of [-TARGET_RADIUS, 0, TARGET_RADIUS]) {
            const p: Point = [
              point.x + edge * Math.cos(angle),
              point.y,
              point.z - edge * Math.sin(angle),
            ];
            const obstacle = ray(origin, p);
            if (obstacle)
              throw Error(
                `${course.name} target ${index} blocked at ${t}s by ${JSON.stringify(obstacle.collider.translation())}`,
              );
          }
        }
      }
    }
  } finally {
    world.removeCollider(screen, false);
    world.step();
  }
});

it("leaves both sides of the lane clear of the old plates and supports", () => {
  for (const side of [-1, 1]) {
    const x = RANGE.x + (side * RANGE.laneWidth) / 2;
    for (const y of [0.6, 1.68, 3.48, 4.5])
      expect(
        ray([x, y, RANGE.firingLine - 1], [x, y, RANGE.firingLine - 13]),
      ).toBeNull();
  }
});

const court = rooms.find(({ zone }) => zone === "court")!;
const gallery = rooms.find(({ zone }) => zone === "atrium")!;

it("doubles the solid exterior walls outward and supports every slab below grade", () => {
  for (const room of rooms) {
    for (const {
      center: [x, , z],
    } of room.slabs)
      expect(ray([x, -4, z], [x, 0, z])?.timeOfImpact).toBeCloseTo(1, 4);
  }
  for (const s of [-1, 1]) {
    const end = COURT.x + s * COURT.halfLength;
    const side = RANGE.x + s * (RANGE.halfWidth - RANGE.wallInset);
    const hall = LAB.z + s * (LAB.halfWidth - 0.2);
    for (const y of [1, 7, 11]) {
      expect(ray([end + s, y, 3], [end, y, 3])?.timeOfImpact).toBeCloseTo(
        0.2,
        4,
      );
      expect(ray([side + s, y, -60], [side, y, -60])?.timeOfImpact).toBeCloseTo(
        0.2,
        4,
      );
      expect(ray([-40, y, hall + s], [-40, y, hall])?.timeOfImpact).toBeCloseTo(
        0.2,
        4,
      );
    }
  }
  expect(
    ray([6, 8, RANGE.back - 2], [6, 8, RANGE.back])?.timeOfImpact,
  ).toBeCloseTo(1.1, 4);
  expect(
    ray([LAB.back - 2, 8, LAB.z], [LAB.back, 8, LAB.z])?.timeOfImpact,
  ).toBeCloseTo(1.28, 4);
});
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
  // Follow each boundary, close to the walls and just behind the posts.
  for (const inset of [0.6, 2.8]) {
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

it("leaves the planter location clear and both concrete ends solid", () => {
  walk([10, 1.04, -18], [10, 1.04, -12]);
  for (const { end } of HOOPS) {
    const wall = COURT.x + end * COURT.halfLength;
    for (const [offset, y, inset] of [
      [-8.64, 2.36, 0],
      [0.62, BOARD_Y, 0],
      [0, 7, 0.2],
      [0.62, 1, 0],
    ]) {
      const z = COURT.z + offset;
      expect(
        ray([COURT.x, y, z], [wall + end, y, z])?.timeOfImpact,
      ).toBeCloseTo(COURT.halfLength + inset);
    }
  }
});

it.each(HOOPS)(
  "curves the support at end $end from the board to the floor and clears the wall",
  ({ end, faceX, rim }) => {
    const back = faceX + end * BOARD_THICKNESS;
    const along = (distance: number) => back + end * distance;
    const z = rim.z;
    const top = (distance: number) =>
      ray([along(distance), BOARD_Y + 1, z], [along(distance), BOARD_Y - 1, z])
        ?.timeOfImpact;

    // Straight for one metre, then the outside of the elbow at 45 degrees.
    expect(top(0.1)).toBeCloseTo(0.9, 3);
    expect(top(1)).toBeCloseTo(0.9, 3);
    const diagonal = 0.65 / Math.sqrt(2);
    expect(top(1 + diagonal)).toBeCloseTo(1.55 - diagonal, 3);
    for (const y of [0.02, 1.83, 2.85]) {
      expect(ray([back, y, z], [along(2), y, z])?.timeOfImpact).toBeCloseTo(
        1.45,
        3,
      );
      expect(
        ray([along(1.55), y, z - 1], [along(1.55), y, z + 1])?.timeOfImpact,
      ).toBeCloseTo(0.9, 3);
    }
    const wall = COURT.x + end * COURT.halfLength;
    expect(
      ray([along(1.8), BOARD_Y, z], [wall + end, BOARD_Y, z])?.timeOfImpact,
    ).toBeCloseTo(Math.abs(wall - along(1.8)), 3);
  },
);

it.each(Object.values(gates))(
  "leaves plain concrete jambs and a rounded, unlit obsidian header at the $label entrance",
  (gate) => {
    const { width, depth, clearance, ceiling } = gate;
    const origin = new Vector3(...gate.center);
    const axis = new Vector3(0, 1, 0);
    const direction = (u: number, y: number, d: number) =>
      new Vector3(u, y, d).applyAxisAngle(axis, gate.yaw);
    const at = (u: number, y: number, d: number) =>
      direction(u, y, d).add(origin);
    const room = gate === gates.court ? court : gallery;
    const material = new MeshBasicMaterial();
    const meshes = batchRoom(room).map(({ geometry, finish }) => {
      const mesh = new Mesh(geometry, material);
      mesh.name = finish;
      return mesh;
    });
    const probe = (origin: Vector3, direction: Vector3) =>
      new Raycaster(origin, direction).intersectObjects(meshes)[0];
    try {
      const overhead = probe(origin, axis);
      expect(overhead.object.name).toBe("obsidian");
      expect(overhead.distance).toBeCloseTo(clearance, 4);
      for (const side of [-1, 1]) {
        // Probe both sides of the joint between the court wall layers as well.
        const offsets = [0];
        if (gate === gates.court) {
          const joint = RACK_DEPTH - depth / 2;
          offsets.push(joint - 0.001, joint + 0.001);
        }
        for (const d of offsets) {
          const jamb = probe(at(0, 1.8, d), direction(side, 0, 0));
          expect(jamb.object.name).toBe("concrete");
          expect(jamb.distance).toBeCloseTo(width / 2, 4);
        }
        const inward = direction(0, 0, -side);
        const face = probe(at(width / 2 + 0.3, 1.8, side), inward);
        expect(face.object.name).toBe("concrete");
        expect(face.distance).toBeCloseTo(1 - depth / 2, 4);
        // Probe the header below the gallery roof. Above it the back of
        // the header is enclosed by the new exterior layer.
        const top = probe(
          at(0, (side === 1 ? gallery.ceiling : ceiling) - 1, side),
          inward,
        );
        expect(top.object.name).toBe("obsidian");
        expect(top.distance).toBeCloseTo(1 - depth / 2, 4);
        const radius = 0.02;
        const center = at(0, clearance + radius, side * (depth / 2 - radius));
        const normal = direction(0, -1, side).normalize();
        const edge = probe(
          center.addScaledVector(normal, 0.1),
          normal.clone().negate(),
        );
        expect(edge.object.name).toBe("obsidian");
        expect(edge.distance).toBeCloseTo(0.1 - radius, 4);
        expect(edge.normal?.dot(normal)).toBeCloseTo(1, 4);
      }
    } finally {
      material.dispose();
      for (const mesh of meshes) mesh.geometry.dispose();
    }
  },
);

it("centers each rack on its half of the wall and continues the obsidian to the ceiling", () => {
  const [center] = court.floor.center;
  const quarter = court.floor.size[0] / 4;
  expect(RACK_CENTERS).toEqual([center - quarter, center + quarter]);
  for (const rack of RACK_CENTERS) {
    const stone = court.pieces.filter(
      (p) => p.finish === "obsidian" && "center" in p && p.center[0] === rack,
    );
    const upper = stone.find(
      (p) => "center" in p && p.center[1] > RACK_LINTEL && p.center[2] > RACK_Z,
    );
    if (!upper || !("center" in upper))
      throw Error("Missing obsidian above rack");
    const {
      center: [, y, z],
      size: [width, height, depth],
    } = upper;
    expect(width).toBe(RACK_WIDTH);
    expect(y + height / 2).toBeCloseTo(courtHeight);
    expect(y - height / 2).toBeCloseTo(RACK_LINTEL, 4);
    expect(z + depth / 2).toBeCloseTo(COURT.entryZ);
    expect(stone).toContainEqual(
      expect.objectContaining({
        center: [rack, (RACK_HEIGHT + RACK_LINTEL) / 2, expect.any(Number)],
        size: [RACK_WIDTH, RACK_LINTEL - RACK_HEIGHT, expect.any(Number)],
      }),
    );
  }
});

it("fits the obsidian and recessed light all the way across each alcove", () => {
  const strips = court.pieces.filter(
    (piece) => piece.finish === "warm" && "center" in piece,
  );
  for (const rack of RACK_CENTERS) {
    expect(strips).toContainEqual(
      expect.objectContaining({
        center: [rack, expect.any(Number), RACK_Z],
        size: [RACK_WIDTH, expect.any(Number), expect.any(Number)],
      }),
    );
    for (const side of [-1, 1]) {
      const x = rack + side * (RACK_WIDTH / 2 - 0.003);
      // The neighbouring lab wall must leave the entire recess clear.
      expect(
        ray([x, 1.5, COURT.entryZ], [x, 1.5, COURT.entryZ - 1])?.timeOfImpact,
      ).toBeCloseTo(RACK_DEPTH, 4);
      const up = (z: number) =>
        ray([x, 1.5, z], [x, 2.5, z])!.timeOfImpact + 1.5;
      expect(up(RACK_Z - 0.14)).toBeCloseTo(RACK_LINTEL, 4);
      expect(up(RACK_Z + 0.14)).toBeCloseTo(RACK_LINTEL, 4);
      expect(up(RACK_Z)).toBeCloseTo(RACK_LINTEL + 0.005, 4);
      expect(ray([x, 1.5, RACK_Z], [x, 0, RACK_Z])?.timeOfImpact).toBeCloseTo(
        1.5 - RACK_HEIGHT,
        4,
      );
      expect(
        ray([x, 0.5, COURT.entryZ + 1], [x, 0.5, RACK_Z])?.timeOfImpact,
      ).toBeCloseTo(1, 4);
    }
  }
});

it("keeps the wall behind each rack continuous on the lab and exterior sides", () => {
  for (const rack of RACK_CENTERS) {
    const rear =
      rack < LAB.entrance
        ? LAB.z + LAB.entryHalfWidth - 0.2
        : COURT.entryZ - 2 * COURT.entryWallDepth;
    const panels = new Set<number>();
    for (const offset of [-1, 0, 1]) {
      const x = rack + offset * (RACK_WIDTH / 2 + 0.1);
      for (const y of [RACK_LINTEL - 0.2, RACK_LINTEL + 0.2]) {
        const hit = ray([x, y, COURT.entryZ - 1], [x, y, COURT.entryZ]);
        expect(hit?.timeOfImpact).toBeCloseTo(rear - (COURT.entryZ - 1), 4);
        panels.add(hit!.collider.handle);
      }
    }
    expect(panels.size).toBe(1);
  }
});

it("rounds the exposed stone lip and keeps the diffuser tight on both sides", () => {
  const meshes = batchRoom(court);
  const stone = new Mesh(
    meshes.find(({ finish }) => finish === "obsidian")!.geometry,
    new MeshBasicMaterial(),
  );
  for (const rack of RACK_CENTERS) {
    // The radius and shading normal should follow the same quarter circle.
    const radius = 0.02;
    const center = new Vector3(
      rack,
      RACK_LINTEL + radius,
      COURT.entryZ - radius,
    );
    for (const angle of [Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8]) {
      const normal = new Vector3(0, -Math.cos(angle), Math.sin(angle));
      const probe = new Raycaster(
        center.clone().addScaledVector(normal, 0.1),
        normal.clone().negate(),
      );
      const [hit] = probe.intersectObject(stone);
      expect(hit.distance).toBeCloseTo(0.1 - radius, 4);
      expect(hit.normal?.dot(normal)).toBeCloseTo(1, 4);
    }
    // Probe the channel just above the diffuser face, clear of the roll.
    for (const side of [-1, 1]) {
      const probe = new Raycaster(
        new Vector3(rack, RACK_LINTEL + 0.006, RACK_Z),
        new Vector3(0, 0, side),
      );
      expect(probe.intersectObject(stone)[0]?.distance).toBeCloseTo(0.08, 4);
    }
  }
  stone.material.dispose();
  meshes.forEach(({ geometry }) => geometry.dispose());
});

it("keeps both alcove lights inside their openings on the finished wall mesh", () => {
  const meshes = batchRoom(court);
  const { geometry } = meshes.find(({ finish }) => finish === "concrete")!;
  const { position, normal, spill: lit } = geometry.attributes;
  bakeSpill(geometry, "court", []);
  const unlit = geometry.attributes.spill;
  const jambs = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    if (lit.getX(i) === unlit.getX(i)) continue;
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    // Only the two inward-facing concrete returns of each opening see the strip.
    const side = normal.getX(i);
    expect(Math.abs(side)).toBeCloseTo(1);
    expect(z).toBeGreaterThan(COURT.entryZ - RACK_DEPTH);
    expect(z).toBeLessThan(COURT.entryZ);
    expect(y).toBeLessThanOrEqual(RACK_LINTEL + 1e-5);
    const rack = RACK_CENTERS.findIndex(
      (center) => Math.abs(x + (side * RACK_WIDTH) / 2 - center) < 1e-5,
    );
    expect(rack).toBeGreaterThanOrEqual(0);
    if (lit.getX(i) - unlit.getX(i) > 0.25) jambs.add(x);
  }
  expect(jambs.size).toBe(2 * RACK_CENTERS.length);
  meshes.forEach(({ geometry }) => geometry.dispose());
});

it("seats all eight balls in round divots within reach on either side of the door", () => {
  for (const item of Object.values(EQUIPMENT)) {
    if (item.kind !== "basketball" || item.automatic) continue;
    const [x, y, z] = item.spawn;
    const depth = (u: number, v: number) =>
      ray([x + u, 1.5, z + v], [x + u, 0, z + v])!.timeOfImpact -
      (1.5 - RACK_HEIGHT);
    expect(depth(0, 0)).toBeCloseTo(RACK_DIVOT_DEPTH, 4);
    const slope = depth(0.08, 0);
    expect(slope).toBeGreaterThan(0);
    expect(slope).toBeLessThan(RACK_DIVOT_DEPTH);
    for (const sign of [-1, 1]) {
      expect(depth(0, sign * 0.08)).toBeCloseTo(slope, 4);
      expect(depth(sign * 0.14, 0)).toBeCloseTo(0, 4);
    }
    // Sweep the full ball down to catch a lip that clips the spawn.
    const drop = world.castShape(
      { x, y: y + 0.2, z },
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: -1, z: 0 },
      new RAPIER.Ball(BALL_RADIUS),
      0,
      1,
      true,
    );
    expect(drop?.time_of_impact).toBeCloseTo(0.2, 3);
    expect(ray([x, 1.83, COURT.entryZ + 1.3], [x, y, z])).toBeNull();
    expect(Math.abs(x - COURT.x)).toBeGreaterThan(gates.court.width / 2);
    expect(z).toBeLessThan(COURT.entryZ);
  }
});

it("gives the atrium and court one inch of glass with matching solid walls", () => {
  for (const room of rooms) {
    for (const pane of room.pieces) {
      if (!("bays" in pane)) continue;
      expect(Math.min(pane.size[0], pane.size[2])).toBeCloseTo(0.0254, 6);
      expect(room.colliders).toContainEqual({
        center: pane.center,
        size: pane.size,
        restitution: 0.68,
        finish: "glass",
      });
    }
  }
});

it("aligns the court header and all four entry panels with the second concrete course", () => {
  const { x, entryZ } = COURT;
  const { clearance } = gates.court;
  expect(clearance).toBe(GOAL_BAY.sill);
  expect(
    ray([x, 1, entryZ - 0.1], [x, 6, entryZ - 0.1])?.timeOfImpact,
  ).toBeCloseTo(clearance - 1, 4);
  const panels = court.pieces
    .filter((piece) => "flutes" in piece)
    .filter((piece) => piece.size[2] === 0);
  expect(panels).toHaveLength(4);
  const batches = batchRoom(court);
  const concrete = new Mesh(
    batches.find((b) => b.finish === "concrete")!.geometry,
    new MeshBasicMaterial(),
  );
  const { form, position } = concrete.geometry.attributes;
  for (const {
    center: [u, y, z],
    size: [width, height],
    flutes,
  } of panels) {
    expect(y - height / 2).toBeCloseTo(clearance, 4);
    expect(y + height / 2).toBeCloseTo(GOAL_BAY.head, 4);
    expect(z).toBeCloseTo(entryZ - 0.2, 4);
    expect(width / flutes).toBeCloseTo(GOAL_BAY.width / 44, 2);
    for (const side of [1, -1]) {
      const exposed = u > gallery.floor.center[0] + gallery.floor.size[0] / 2;
      const face =
        side === 1 ? entryZ : entryZ - (exposed ? 2 : 1) * COURT.entryWallDepth;
      const [lower] = new Raycaster(
        new Vector3(u, 1, face + side),
        new Vector3(0, 0, -side),
        0,
        2,
      ).intersectObject(concrete);
      expect(lower.distance).toBeCloseTo(1, 4);
      const i = lower.face!.a;
      expect(position.getY(i) - form.getY(i) + 2 * form.getW(i)).toBeCloseTo(
        clearance,
        4,
      );
    }
  }
  concrete.material.dispose();
  batches.forEach(({ geometry }) => geometry.dispose());
});

it("keeps the near sideline flush outside the recessed concrete panels", () => {
  const west = COURT.x - COURT.halfLength;
  const east = COURT.x + COURT.halfLength;
  const rackEdge = RACK_CENTERS[1] + 1;
  for (const x of [
    west + 0.5,
    (west + LAB.entrance) / 2,
    LAB.entrance - 0.5,
    ...RACK_CENTERS,
    rackEdge,
    (rackEdge + east) / 2,
    east - 0.5,
  ]) {
    for (const y of [0.3, 6, courtHeight - 0.3]) {
      const hit = ray([x, y, COURT.entryZ + 1], [x, y, COURT.entryZ - 1]);
      const overRack = RACK_CENTERS.some(
        (rack) => Math.abs(x - rack) <= RACK_WIDTH / 2,
      );
      const recessed = y > GOAL_BAY.sill && y < GOAL_BAY.head && !overRack;
      expect(hit?.timeOfImpact).toBeCloseTo(recessed ? 1.2 : 1, 4);
      expect(hit?.collider.restitution()).toBeCloseTo(0.5);
    }
  }
  const nearSide = court.pieces.filter(
    (piece) =>
      ("bays" in piece || "clip" in piece) && piece.center[2] < COURT.z,
  );
  expect(nearSide).toHaveLength(0);
});

it("keeps glass on the exposed far sideline with slim clips every two metres", () => {
  const clips = court.pieces.filter((piece) => "clip" in piece);
  const glass = court.pieces.filter((piece) => "bays" in piece);
  expect(glass).toHaveLength(1);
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
      for (const jaw of [-1, 1]) {
        const levels = seam
          .filter(({ center }) => Math.sign(center[2] - z) === jaw)
          .map(({ center }) => center[1]);
        expect(levels).toEqual([1, 3, 5, 7, 9, 11]);
      }
      for (const {
        center: [, , u],
        size: [, height, depth],
      } of seam) {
        expect(Math.abs(u - z)).toBeCloseTo((thickness + depth) / 2, 5);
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
      { court: 1, atrium: 2, range: 1, lab: 9 }[room.zone],
    );
    for (const {
      center: [x, y, z],
      size: [w, , d],
    } of room.diffusers) {
      update(x, z);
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

it.each([30, 60, 120])(
  "retargets a room fade without a jump at %i fps",
  (fps) => {
    const lights = createRoomLights();
    const { range } = lights;
    const panel = range.diffuser.clone();
    const strip = range.strip.clone();
    function advance() {
      for (let i = 0; i < fps / 10; i++) lights.update(1 / fps);
    }

    range.set({ ...range.settings, mode: "color", hue: 0, saturation: 1 });
    advance();
    expect(range.tint.g).toBeCloseTo(0.5);
    const midway = range.tint.clone();
    range.set({ ...range.settings, hue: 2 / 3 });
    expect(range.tint).toEqual(midway);
    advance();
    expect(range.tint.r).toBeCloseTo(0.5);
    expect(range.tint.g).toBeCloseTo(0.25);
    expect(range.tint.b).toBeCloseTo(0.75);
    expect(range.diffuser).toEqual(panel.multiply(range.tint));
    expect(range.strip).toEqual(strip.multiply(range.tint));
    // Receiving the same setting on release must not extend the fade.
    range.receive({ ...range.settings });
    advance();
    expect(range.tint.getHex()).toBe(0x0000ff);
    range.set({ ...range.settings, mode: "white" });
    advance();
    range.set({ ...range.settings, on: false });
    advance();
    expect(range.tint.getHex()).toBe(0);
  },
);

it("keeps color and power with the correct room as the six area lights move between fixtures", () => {
  const lighting = createRoomLights();
  lighting.range.set({ ...lighting.range.settings, on: false });
  lighting.lab.set({ ...lighting.lab.settings, mode: "color", hue: 0.6 });
  lighting.court.set({ ...lighting.court.settings, warmth: 1 });
  lighting.update(0.1);
  expect(lighting.lab.tint.r).toBeLessThan(1);
  expect(lighting.court.tint.b).toBeLessThan(1);
  const lights = createPanelLights(lighting);
  for (const room of rooms) {
    const control = lighting[room.zone];
    for (const {
      center: [x, , z],
    } of room.diffusers) {
      lights.update(x, z);
      const lamp = lights.group.children.find(
        (o) => o.position.x === x && o.position.z === z,
      ) as RectAreaLight;
      expect(lamp.intensity > 0).toBe(control.settings.on);
      expect(lamp.color.equals(control.diffuser)).toBe(true);
    }
  }
});

it("keeps one panelled range light active all the way down the lane", () => {
  const range = rooms.find((room) => room.zone === "range")!;
  const [{ center, size }] = range.diffusers;
  expect(center[0]).toBe(RANGE.x);
  expect(center[2]).toBe((RANGE.entrance + RANGE.back) / 2);
  expect(size[2]).toBeGreaterThan(RANGE.entrance - RANGE.back - 7);
  expect(size[2]).toBeGreaterThan(10 * size[0]);
  const panels = range.pieces.filter((piece) => "grid" in piece);
  expect(panels).toHaveLength(1);
  expect(panels[0].size).toEqual([size[0], 0.04, size[2]]);

  const lights = createPanelLights();
  for (const z of [RANGE.entrance - 3, RANGE.firingLine, RANGE.back + 3]) {
    lights.update(RANGE.x, z);
    const lamp = lights.group.children.find((l) => l.position.z === center[2]);
    expect(lamp).toBeInstanceOf(RectAreaLight);
    expect((lamp as RectAreaLight).intensity).toBeGreaterThan(1);
  }
});

it("keeps the court light solid across midcourt and leaves a concrete border", () => {
  const { x, z } = COURT;
  expect(ray([x, 1, z + 10.5], [x, 13, z + 10.5])?.timeOfImpact).toBeCloseTo(
    courtHeight - 1,
  );
  for (const u of [x - 15, x, x + 15])
    for (const v of [z - 9, z, z + 9])
      expect(ray([u, 1, v], [u, 13, v])?.timeOfImpact).toBeCloseTo(
        courtHeight - 1.06,
      );
  expect(ray([6, 1, -18], [6, 12, -18])?.timeOfImpact).toBeCloseTo(8.94);
});

it("centers both scoreboards above the hoops and keeps the resets clear of the posts", () => {
  expect(SCOREBOARDS.map(({ end }) => end)).toEqual([-1, 1]);
  const court = rooms.find((room) => room.zone === "court")!;
  for (const { end, button, wallX, z } of SCOREBOARDS) {
    expect(z).toBe(COURT.z);
    const panel = court.pieces.find(
      (p) => "flutes" in p && p.end === end && p.center[2] === z,
    );
    expect(panel).toMatchObject({
      center: [wallX + end * 0.2, (GOAL_BAY.sill + GOAL_BAY.head) / 2, z],
      size: [0, GOAL_BAY.head - GOAL_BAY.sill, GOAL_BAY.width],
    });
    expect(Math.abs(button.z - z) + RESET_BUTTON_SIZE.width / 2).toBeLessThan(
      GOAL_BAY.width / 2,
    );
    expect(button.y + RESET_BUTTON_SIZE.height / 2).toBeLessThan(1.83);
    const approach = button.x - end * 1.4;
    walk([COURT.x, 1.04, COURT.z], [approach, 1.04, button.z]);
    expect(ray([approach, 1.83, button.z], button.toArray())).toBeNull();
  }
});

it("recesses every fluted face 20 cm and closes all four edges in rendering and physics", () => {
  for (const room of rooms) {
    const panels = room.pieces.filter((piece) => "flutes" in piece);
    if (!panels.length) continue;
    const surface = surfaceQuery([room], "all");
    for (const { center, size, end } of panels) {
      const side = size[2] === 0;
      const y = center[1],
        h = size[1];
      const along = side ? center[0] : center[2];
      const width = side ? size[0] : size[2];
      const at = (depth: number, height: number, u: number): Point =>
        side ? [u, height, depth] : [depth, height, u];
      const wall = side
        ? room.zone === "court"
          ? COURT.entryZ
          : LAB.z + end * (LAB.halfWidth - 0.2)
        : room.zone === "court"
          ? COURT.x + end * COURT.halfLength
          : room.zone === "range"
            ? RANGE.x + end * (RANGE.halfWidth - 0.2)
            : LAB.hall - 0.2;
      function probe(origin: Point, direction: Point, distance: number) {
        const start = new Vector3(...origin);
        const dir = new Vector3(...direction);
        const hit = surface(new Raycaster(start, dir, 0, distance + 0.1))!;
        expect(hit.distance).toBeCloseTo(distance, 4);
        expect(
          ray(origin, start.addScaledVector(dir, distance + 0.1).toArray())
            ?.timeOfImpact,
        ).toBeCloseTo(distance, 4);
        return hit.finish;
      }
      const forward = at(end, 0, 0);
      expect(probe(at(wall - end, y, along), forward, 1.2)).toBe("concrete");
      const inside = at(wall + end * 0.1, y, along);
      for (const sign of [-1, 1]) {
        probe(inside, [0, sign, 0], h / 2);
        // The interior range piers cover the last 125 mm of each panel.
        const overlap =
          room.zone === "range" &&
          along + sign * 6 > RANGE.back &&
          along + sign * 6 < RANGE.entrance
            ? 0.125
            : 0;
        probe(inside, at(0, 0, sign), width / 2 - overlap);
        if (side && room.zone === "lab") {
          const pier = along + sign * (width / 2 + 0.1);
          const level = sign < 0 ? 1 : LAB.ceiling - 1;
          expect(probe(at(wall - end, level, along), forward, 1)).toBe(
            "concrete",
          );
          for (const v of [level, y])
            expect(probe(at(wall - end, v, pier), forward, 1)).toBe("obsidian");
        }
      }
    }
  }
});

it.each([
  { zone: "court", count: 6, ribs: 44, axis: 0 },
  { zone: "court", count: 4, ribs: null, axis: 2 },
  { zone: "lab", count: 2, ribs: 48, axis: 0 },
  { zone: "lab", count: 16, ribs: 34, axis: 2 },
  { zone: "range", count: 20, ribs: 72, axis: 0 },
])(
  "maps fluting onto $count flat panels in the $zone concrete mesh",
  ({ zone, count, ribs, axis }) => {
    const room = rooms.find((r) => r.zone === zone)!;
    const panels = room.pieces
      .filter((piece) => "flutes" in piece)
      .filter((piece) => piece.size[axis] === 0);
    expect(panels).toHaveLength(count);
    const meshes = batchRoom(room);
    const { geometry } = meshes.find((m) => m.finish === "concrete")!;
    const { position, normal, form } = geometry.attributes;
    const mapped = [];
    for (let i = 0; i < form.count; i++) {
      if (form.getZ(i) === 0 && form.getW(i) > 0) mapped.push(i);
    }
    const along = 2 - axis;
    for (const { center, size, end, flutes } of panels) {
      const vertices = mapped.filter(
        (i) =>
          Math.abs(position.getComponent(i, axis) - center[axis]) < 0.00001 &&
          Math.abs(position.getComponent(i, along) - center[along]) <=
            size[along] / 2 + 0.001,
      );
      // Only the sparse lighting grid should remain.
      expect(vertices.length).toBe(
        (Math.ceil(size[along] / 1.5) + 1) * (Math.ceil(size[1] / 1.5) + 1),
      );
      const repeats = vertices.map((i) => form.getX(i));
      expect(Math.min(...repeats)).toBeCloseTo(0, 4);
      expect(Math.max(...repeats)).toBeCloseTo(ribs ?? flutes, 4);
      for (const i of vertices) expect(normal.getComponent(i, axis)).toBe(-end);
    }
    meshes.forEach(({ geometry }) => geometry.dispose());
  },
);

it("emits only from the bottom of the range strips and washes the walls below", () => {
  const batches = batchRoom(rooms.find((room) => room.zone === "range")!);
  const { normal, position: lights } = batches.find((b) => b.finish === "warm")!
    .geometry.attributes;
  const strips = new Set<number>();
  for (let i = 0; i < normal.count; i++) {
    if (lights.getY(i) < 3) continue;
    expect(normal.getY(i)).toBeCloseTo(-1);
    strips.add(Math.sign(lights.getX(i) - RANGE.x));
  }
  expect(strips).toEqual(new Set([-1, 1]));
  const lit = new Set<number>();
  for (const { geometry } of batches) {
    const { position, spill } = geometry.attributes;
    // Above the firing counters only the strips add warm spill. Ceiling
    // lights contribute equally to the red and green channels.
    if (spill)
      for (let i = 0; i < spill.count; i++) {
        const warm = spill.getX(i) - spill.getY(i);
        if (position.getY(i) < 3 || warm <= 0) continue;
        expect(position.getY(i)).toBeLessThan(rangeStrip.height);
        const x = position.getX(i) - RANGE.x;
        expect(Math.abs(x)).toBeGreaterThan(RANGE.halfWidth - rangeStrip.inset);
        if (warm > 0.1) lit.add(Math.sign(x));
      }
    geometry.dispose();
  }
  expect(lit).toEqual(new Set([-1, 1]));
});

it("turns square panel courses and profiled skirting around both range corners", () => {
  const batches = rooms
    .filter((r) => r.zone === "atrium" || r.zone === "range")
    .flatMap(batchRoom);
  const material = new MeshBasicMaterial();
  const meshes = batches.map(({ geometry, finish }) => {
    const mesh = new Mesh(geometry, material);
    mesh.name = finish;
    return mesh;
  });
  try {
    for (const side of [-1, 1]) {
      const x = RANGE.x + side * (RANGE.halfWidth - 1.2);
      const z = RANGE.entrance - gates.range.depth / 2 - 1;
      for (const dir of [new Vector3(side, 0, 0), new Vector3(0, 0, 1)]) {
        const probe = (y: number) =>
          new Raycaster(new Vector3(x, y, z), dir).intersectObjects<Mesh>(
            meshes,
          )[0];
        const wall = probe(1.5);
        expect(wall.object.name).toBe("concrete");
        const { form, position } = wall.object.geometry.attributes;
        const i = wall.face!.a;
        expect(form.getZ(i)).toBeCloseTo(rangePanel);
        expect(form.getW(i)).toBeCloseTo(rangePanel);
        expect(position.getY(i) - form.getY(i)).toBeCloseTo(rangeBase);
        const cap = probe(rangeBase - 0.02);
        const face = probe(rangeBase / 2);
        expect(cap.object.name).toBe("steel");
        expect(cap.distance).toBeLessThan(face.distance);
        expect(face.distance).toBeLessThan(wall.distance);
        expect(probe(rangeBase + 0.01).distance).toBeCloseTo(wall.distance);
      }
    }
  } finally {
    material.dispose();
    batches.forEach(({ geometry }) => geometry.dispose());
  }
});

it("keeps the cast panels aligned to the large walls without tiling over the flutes", () => {
  for (const room of rooms) {
    const batches = batchRoom(room);
    const { form, position, normal } = batches.find(
      (b) => b.finish === "concrete",
    )!.geometry.attributes;
    const relief = room.pieces
      .filter((piece) => "flutes" in piece)
      .map(({ center, size: [w, h, d] }) =>
        new Box3().setFromCenterAndSize(
          new Vector3(...center),
          new Vector3(w ? w - 0.2 : 0.002, h - 0.002, d ? d - 0.2 : 0.002),
        ),
      );
    const point = new Vector3();
    let panels = 0;
    for (let i = 0; i < form.count; i++) {
      if (form.getZ(i) === 0) continue;
      if (
        form.getZ(i) < 2 ||
        form.getW(i) < 1.7 ||
        Math.abs(normal.getY(i)) > 0.01
      )
        throw Error("Formwork on a narrow or nonvertical face");
      point.fromBufferAttribute(position, i);
      if (relief.some((panel) => panel.containsPoint(point)))
        throw Error("Formwork bleeds into a ribbed wall");
      panels++;
    }
    expect(panels).toBeGreaterThan(0);
    batches.forEach((b) => b.geometry.dispose());
  }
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
it("keeps the atrium floor lighting neutral up to all three gates", () => {
  const meshes = batchRoom(rooms.find(({ zone }) => zone === "atrium")!);
  const { normal, spill } = meshes.find(({ finish }) => finish === "tile")!
    .geometry.attributes;
  let maxRatio = 0;
  for (let i = 0; i < spill.count; i++) {
    if (normal.getY(i) < 0.99) continue;
    const r = spill.getX(i),
      g = spill.getY(i),
      b = spill.getZ(i);
    maxRatio = Math.max(maxRatio, Math.max(r, g, b) / Math.min(r, g, b));
  }
  expect(maxRatio).toBeGreaterThanOrEqual(1);
  expect(maxRatio).toBeLessThan(1.1);
  meshes.forEach(({ geometry }) => geometry.dispose());
});

it("keeps the caldera in camera range and the forest outside the shell", () => {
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
    // The main island has hills of its own, up to 39 m above the court.
    if (y > 45) nearestPeak = Math.min(nearestPeak, distance);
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
  expect(nearestPeak).toBeGreaterThan(1000);
  expect(nearestPeak).toBeLessThan(1300);
  expect(farthest).toBeGreaterThan(2100);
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
  expect(farthest + offset).toBeLessThan(gameCamera.far);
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
      const [x, y, z] = transform.elements.slice(12);
      if (y <= WATER_Y) throw Error("Submerged tree");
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
  // Forest reaches both the satellite island and the surrounding rim.
  expect(farTrees.filter((d) => d < 720).length).toBeGreaterThan(1000);
  expect(farTrees.filter((d) => d > 1000).length).toBeGreaterThan(1000);
  expect(Math.max(...farTrees) + offset).toBeLessThan(gameCamera.far);
  view.dispose();
});
it("repeats the same solar orbit and fog for late joins while preserving indoor fill at night", () => {
  const sky = new Daylight(new Weather(8846, "clear")),
    late = new Daylight(new Weather(8846, "clear"));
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

it("tracks the illuminated moon at night and repeats its orbit", () => {
  const sky = new Daylight(new Weather(8846, "clear"));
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
