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
  TorusGeometry,
  ShapeGeometry,
  PointLight,
  SpotLight,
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
} from "@/constants/basketball";
import { BasketballHoop } from "./BasketballHoop";

extend({
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ExtrudeGeometry,
  InstancedMesh,
  LatheGeometry,
  TorusGeometry,
  ShapeGeometry,
  PointLight,
  SpotLight,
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
  // Rapier creates the rim and bracket colliders in an effect after mount.
  await vi.waitFor(() =>
    expect(physics.world.colliders.len()).toBe(3 * HOOPS.length),
  );
  advance(0);
  advance(0.02);
  scene.updateMatrixWorld(true);
  const { world: physicsWorld, rapier } = physics;
  const meshes = (name: string) =>
    scene.getObjectsByProperty("name", name) as Mesh[];
  const boards = meshes("Matte backboard");
  const rims = meshes("Rim");
  const strips = meshes("Score strip") as Mesh<
    ShapeGeometry,
    MeshBasicMaterial
  >[];
  for (const group of [boards, rims, strips]) expect(group).toHaveLength(2);
  for (const [i, { end, rim, faceX }] of HOOPS.entries()) {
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
    above.z += RIM_RADIUS;
    expect(
      physicsWorld.castRay(new rapier.Ray(above, down), 2, true)?.timeOfImpact,
    ).toBeCloseTo(0.98, 3);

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
  }
  const colors = () =>
    strips.map((strip) => "#" + strip.material.color.getHexString());
  const off = colors();
  world.emit(BASKET_CUE, { round: world.epoch("scores"), end: -1, shooter: 1 });
  advance(0.1);
  expect(colors()).toEqual([getPlayerLightColor(2), off[1]]);
  world.emit(BASKET_CUE, { round: world.epoch("scores"), end: 1, shooter: 7 });
  advance(0.2);
  expect(colors()).toEqual([getPlayerLightColor(2), getPlayerLightColor(5)]);
  advance(3.3);
  expect(colors()).toEqual(off);
});
