// @vitest-environment happy-dom
import { extend } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import {
  Box3,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ExtrudeGeometry,
  InstancedMesh,
  LatheGeometry,
  ShapeGeometry,
  RectAreaLight,
  Vector3,
  Raycaster,
} from "three";
import { expect, it, vi } from "vitest";
import { Doc } from "yjs";
import { SharedWorld } from "@/sync/SharedWorld";
import { BASKET_CUE } from "@/games/basketball/scoring";
import { getPlayerLightColor } from "@/utils/colors";
import { EquipmentProvider } from "@/gameplay/EquipmentContext";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BOARD_Y,
  HOOPS,
  COURT,
  RIM_RADIUS,
  RIM_CENTERLINE,
  RIM_ROD_RADIUS,
} from "@/constants/basketball";
import { BasketballHoop } from "./BasketballHoop";

extend({
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ExtrudeGeometry,
  InstancedMesh,
  LatheGeometry,
  ShapeGeometry,
  RectAreaLight,
});
const world = new SharedWorld(new Doc());
const sync = {
  sync: { world },
  myId: 1,
  myColorIndex: 2,
  getPlayers: () => new Map([[7, { colorIndex: 5 }]]),
};
vi.mock("@/sync/GameSyncProvider", () => ({ useGameSync: () => sync }));

it("aligns both boards, rings and colliders and flashes just the scoring end", async () => {
  let physics!: ReturnType<typeof useRapier>;
  function Fixture() {
    physics = useRapier();
    return (
      <EquipmentProvider>
        {HOOPS.map((hoop) => (
          <BasketballHoop key={hoop.end} hoop={hoop} />
        ))}
      </EquipmentProvider>
    );
  }
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(<Fixture />);
  // Board, ring and bracket stay independent of the decorative hardware.
  await vi.waitFor(() =>
    expect(physics.world.colliders.len()).toBe(3 * HOOPS.length),
  );
  advance(0);
  advance(0.02);
  scene.updateMatrixWorld(true);
  const { world: physicsWorld, rapier } = physics;
  const meshes = (name: string) =>
    scene.getObjectsByProperty("name", name) as Mesh[];
  const boards = meshes("Matte backboard") as Mesh<
    ExtrudeGeometry,
    MeshStandardMaterial
  >[];
  const rims = meshes("Rim");
  const hardware = meshes("Rim hardware");
  const strips = meshes("Score strip") as Mesh<
    ShapeGeometry,
    MeshStandardMaterial
  >[];
  for (const group of [boards, rims, strips, hardware])
    expect(group).toHaveLength(2);
  expect(scene.getObjectsByProperty("isPointLight", true)).toHaveLength(0);
  const edges = strips.map((strip) =>
    strip.children.filter(
      (obj): obj is RectAreaLight => obj instanceof RectAreaLight,
    ),
  );
  for (const [i, { end, rim, faceX }] of HOOPS.entries()) {
    const mounting = new Box3().setFromObject(hardware[i]);
    expect(end === 1 ? mounting.max.x : mounting.min.x).toBeCloseTo(faceX, 5);
    const ringBounds = new Box3().setFromObject(rims[i]);
    expect(ringBounds.max.z - ringBounds.min.z).toBeCloseTo(
      2 * (RIM_RADIUS + 2 * RIM_ROD_RADIUS),
      5,
    );
    const bounds = new Box3().setFromObject(boards[i]);
    expect(end === 1 ? bounds.min.x : bounds.max.x).toBeCloseTo(faceX, 4);
    expect(bounds.max.z - bounds.min.z).toBeCloseTo(BOARD_WIDTH, 3);
    expect(bounds.max.y - bounds.min.y).toBeCloseTo(BOARD_HEIGHT, 3);
    expect(
      rims[i].getWorldPosition(new Vector3()).distanceTo(rim),
    ).toBeLessThan(0.0001);

    const shot = new rapier.Ray(
      { x: COURT.x, y: BOARD_Y, z: COURT.z },
      { x: end, y: 0, z: 0 },
    );
    expect(physicsWorld.castRay(shot, 20, true)?.timeOfImpact).toBeCloseTo(
      Math.abs(faceX - COURT.x),
      4,
    );
    const down = { x: 0, y: -1, z: 0 };
    const above = rim.clone().add(new Vector3(0, 1, 0));
    expect(
      physicsWorld.castRay(new rapier.Ray(above, down), 2, true),
    ).toBeNull();
    above.z += RIM_CENTERLINE;
    expect(
      new Raycaster(above, new Vector3(0, -1, 0)).intersectObject(rims[i])[0]
        .distance,
    ).toBeCloseTo(1, 4);
    expect(
      physicsWorld.castRay(new rapier.Ray(above, down), 2, true)?.timeOfImpact,
    ).toBeCloseTo(1, 4);
    // The lip is at the scoring plane, with a clear 18-inch opening.
    const across = new rapier.Ray(
      { ...rim, y: rim.y - RIM_ROD_RADIUS },
      { x: 0, y: 0, z: 1 },
    );
    expect(physicsWorld.castRay(across, 1, true)?.timeOfImpact).toBeCloseTo(
      RIM_RADIUS,
      4,
    );

    const hit = (z: number, y: number) =>
      new Raycaster(
        new Vector3(COURT.x, y + BOARD_Y, COURT.z + z),
        new Vector3(end, 0, 0),
      ).intersectObject(strips[i]).length;
    for (const side of [-1, 1]) {
      expect(hit(side * (BOARD_WIDTH / 2 - 0.035), 0)).toBeGreaterThan(0);
      expect(hit(0, side * (BOARD_HEIGHT / 2 - 0.035))).toBeGreaterThan(0);
    }
    expect(hit(0, 0)).toBe(0);
    expect(edges[i]).toHaveLength(4);
    for (const light of edges[i]) {
      const p = light.getWorldPosition(new Vector3());
      expect(p.x).toBeCloseTo(faceX - end * 0.002, 5);
      expect(hit(p.z - COURT.z, p.y - BOARD_Y)).toBeGreaterThan(0);
      // RectAreaLight emits along local -Z, toward midcourt at either end.
      expect(light.getWorldDirection(new Vector3()).x).toBeCloseTo(end);
      expect(Math.min(light.height, light.width)).toBeCloseTo(0.023);
      expect(light.intensity).toBe(0);
    }
  }
  const colors = () =>
    strips.map(({ material }, i) => {
      const on = material.emissiveIntensity > 0;
      expect(boards[i].material.emissiveIntensity > 0).toBe(on);
      for (const edge of edges[i]) {
        expect(edge.intensity > 0).toBe(on);
        if (on) expect(edge.color).toEqual(material.emissive);
      }
      return on ? "#" + material.emissive.getHexString() : null;
    });
  expect(colors()).toEqual([null, null]);
  world.emit(BASKET_CUE, { round: world.epoch("scores"), end: -1, shooter: 1 });
  advance(0.1);
  expect(colors()).toEqual([getPlayerLightColor(2), null]);
  world.emit(BASKET_CUE, { round: world.epoch("scores"), end: 1, shooter: 7 });
  advance(0.2);
  expect(colors()).toEqual([getPlayerLightColor(2), getPlayerLightColor(5)]);
  const full = edges[0][0].intensity;
  advance(2.8);
  expect(edges[0][0].intensity).toBeGreaterThan(0);
  expect(edges[0][0].intensity).toBeLessThan(full);
  advance(3.3);
  expect(colors()).toEqual([null, null]);
  const round = world.epoch("scores");
  world.emit(BASKET_CUE, { round, end: 1, shooter: 1 });
  advance(3.4);
  expect(colors()).toEqual([null, getPlayerLightColor(2)]);
  world.reset("scores");
  advance(3.5);
  world.emit(BASKET_CUE, { round, end: 1, shooter: 1 });
  advance(3.6);
  expect(colors()).toEqual([null, null]);
});
