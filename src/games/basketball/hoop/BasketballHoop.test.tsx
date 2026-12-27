// @vitest-environment happy-dom
import { extend } from "@react-three/fiber";
import { useRapier, BallCollider, RigidBody } from "@react-three/rapier";
import {
  Box3,
  Color,
  ShaderLib,
  type WebGLRenderer,
  Mesh,
  MeshStandardMaterial,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  RectAreaLight,
  Vector3,
  Raycaster,
} from "three";
import { expect, it, vi, onTestFinished, beforeEach } from "vitest";
import { Doc } from "yjs";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import {
  BACKBOARD_CUE,
  BASKET_CUE,
  shotCredit,
} from "@/games/basketball/scoring";
import { getPlayerColor, getPlayerLightColor } from "@/utils/colors";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { DAY_MS, Daylight } from "@/world/environment/sky/Daylight";
import {
  BACKBOARD_SQUARE_HEIGHT,
  BACKBOARD_SQUARE_WIDTH,
  BALL_RADIUS,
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
import { Basketballs } from "@/games/basketball/ball/Basketballs";
import { audioManager } from "@/engine/audio/AudioManager";
import { createBackboardDisplay } from "./backboard";

extend({
  Group,
  Mesh,
  MeshStandardMaterial,
  ExtrudeGeometry,
  InstancedMesh,
  LatheGeometry,
  RectAreaLight,
});
let world: SharedWorld;
beforeEach(() => {
  const doc = new Doc();
  world = new SharedWorld(doc);
  onTestFinished(() => doc.destroy());
});
const sync = {
  get sync() {
    return { world };
  },
  myId: 1,
  myColorIndex: 2,
  broadcastSoundEvent: vi.fn(),
  getPlayers: () => new Map([[7, { colorIndex: 5 }]]),
};
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => sync,
}));

function display(board: Mesh) {
  const material = board.material as MeshStandardMaterial;
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
    MeshStandardMaterial["onBeforeCompile"]
  >[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader.uniforms;
}

it("aligns both boards, rings and colliders and fills just the scoring end from the rim out", async () => {
  let physics!: ReturnType<typeof useRapier>;
  const sky = new Daylight();
  sky.update(DAY_MS * 0.25);
  function Fixture() {
    physics = useRapier();
    return (
      <EquipmentProvider>
        {HOOPS.map((hoop) => (
          <BasketballHoop key={hoop.end} hoop={hoop} sky={sky} />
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
  const boards = meshes("LED backboard") as Mesh<
    ExtrudeGeometry,
    MeshStandardMaterial
  >[];
  const rims = meshes("Rim");
  const targets = meshes("Backboard target");
  const hardware = meshes("Rim hardware");
  expect(meshes("Score strip")).toHaveLength(0);
  const lights = scene.getObjectsByProperty(
    "isRectAreaLight",
    true,
  ) as RectAreaLight[];
  for (const group of [boards, targets, rims, lights, hardware])
    expect(group).toHaveLength(2);
  const screens = boards.map(display);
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
    const target = new Box3().setFromObject(targets[i]);
    expect(target.max.z - target.min.z).toBeCloseTo(BACKBOARD_SQUARE_WIDTH, 4);
    expect(target.min.y).toBeCloseTo(rim.y, 4);
    expect(target.max.y).toBeCloseTo(rim.y + BACKBOARD_SQUARE_HEIGHT, 4);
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

    const light = lights[i];
    expect(light.getWorldPosition(new Vector3()).x).toBeCloseTo(
      faceX - end * 0.002,
      5,
    );
    // RectAreaLight emits along local -Z, toward midcourt at either end.
    expect(light.getWorldDirection(new Vector3()).x).toBeCloseTo(end);
    expect(light.intensity).toBe(0);
  }
  const round = world.epoch("scores");
  const radii = () => screens.map((screen) => screen.fillRadius.value);
  const chime = vi.spyOn(audioManager, "playBasket");
  onTestFinished(() => chime.mockRestore());
  expect(radii()).toEqual([0, 0]);
  world.emit(BASKET_CUE, { round, end: -1, shooter: 1, points: 2 });
  expect(chime).toHaveBeenCalledExactlyOnceWith(HOOPS[0].rim.toArray());
  const radiusAt = (fraction: number) => {
    advance(0.02 + 0.72 * fraction);
    return radii()[0];
  };
  const start = radiusAt(0);
  expect(start).toBeGreaterThan(0);
  expect(start).toBeLessThan(BALL_RADIUS);
  expect(lights[0].width).toBeCloseTo(2 * start);
  expect(lights[0].height).toBeCloseTo(2 * start);
  expect(lights[0].getWorldPosition(new Vector3()).y).toBeCloseTo(
    HOOPS[0].rim.y,
  );
  expect(screens[0].scoreColor.value).toEqual(
    new Color(getPlayerLightColor(2)),
  );
  expect(radii()[1]).toBe(0);
  world.receive(BASKET_CUE, { round, end: 1, shooter: 7, points: 3 });
  expect(chime).toHaveBeenCalledTimes(2);
  expect(chime).toHaveBeenLastCalledWith(HOOPS[1].rim.toArray());
  const quarter = radiusAt(0.25);
  const middle = radiusAt(0.5);
  const threeQuarters = radiusAt(0.75);
  const travel = radiusAt(1) - start;
  // Circular easing covers only 6.7% of the distance in each outer quarter.
  expect((quarter - start) / travel).toBeCloseTo(0.0669873, 6);
  expect((middle - start) / travel).toBeCloseTo(0.5, 6);
  expect((threeQuarters - start) / travel).toBeCloseTo(0.9330127, 6);
  expect(radii()[1]).toBeGreaterThan(0);
  expect(screens[1].scoreColor.value).toEqual(
    new Color(getPlayerLightColor(5)),
  );
  expect(screens.map((s) => s.ringCount.value)).toEqual([2, 3]);
  const firstRadius = screens[0].ringRadius.value;
  expect(firstRadius).toBeGreaterThan(0);
  const daylight = lights[0].intensity;
  expect(daylight).toBeGreaterThan(1.6);
  sky.update(DAY_MS * 0.75);
  advance(1);
  expect(screens[0].ringRadius.value).toBeGreaterThan(firstRadius);
  const farCorner = Math.hypot(
    BOARD_WIDTH / 2,
    BOARD_Y + BOARD_HEIGHT / 2 - HOOPS[0].rim.y,
  );
  for (const radius of radii()) expect(radius).toBeGreaterThan(farCorner);
  const full = lights[0].intensity;
  expect(full).toBeGreaterThan(daylight);
  expect(screens[0].night.value).toBe(1);
  expect(lights[0].width).toBeCloseTo(BOARD_WIDTH - 0.08);
  expect(lights[0].height).toBeCloseTo(BOARD_HEIGHT - 0.08);
  advance(2);
  expect(lights[0].intensity).toBeGreaterThan(0);
  expect(lights[0].intensity).toBeLessThan(full);
  expect(screens[0].scoreColor.value.r).toBeLessThan(1);
  advance(3);
  expect(radii()).toEqual([0, 0]);
  expect(screens.map((s) => s.ringCount.value)).toEqual([0, 0]);
  expect(lights.map((light) => light.intensity)).toEqual([0, 0]);
  world.emit(BASKET_CUE, { round, end: 1, shooter: 1 });
  advance(3.1);
  expect(radii()[1]).toBeGreaterThan(0);
  expect(screens[1].ringCount.value).toBe(0);
  world.reset("scores");
  chime.mockClear();
  world.receive(BASKET_CUE, { round, end: 1, shooter: 1 });
  expect(chime).not.toHaveBeenCalled();
  advance(3.2);
  expect(radii()).toEqual([0, 0]);
});

it("uses the shot color for the LEDs and spill even when local and remote appearances disagree", async () => {
  const mount = await createPhysicsScene();
  const { scene, advance } = await mount(
    <EquipmentProvider>
      <BasketballHoop hoop={HOOPS[1]} />
    </EquipmentProvider>,
  );
  const screen = display(scene.getObjectByName("LED backboard") as Mesh);
  const lamp = scene.getObjectByProperty(
    "isRectAreaLight",
    true,
  ) as RectAreaLight;
  const round = world.epoch("scores");
  advance(0);
  // The local player is now color 2, the cached peer is 5, and player 9 left.
  // In all three cases the release color should win, including index zero.
  const shots = [
    [1, 10],
    [7, 0],
    [9, 8],
  ];
  for (const [i, [shooter, colorIndex]] of shots.entries()) {
    const cue = { round, end: 1, shooter, colorIndex };
    if (shooter === 1) world.emit(BASKET_CUE, cue);
    else world.receive(BASKET_CUE, cue);
    advance((i + 1) * 0.1);
    const expected = new Color(getPlayerLightColor(colorIndex));
    expect(screen.scoreColor.value).toEqual(expected);
    expect(lamp.color.getHex()).toBe(expected.getHex());
  }
  world.receive(BASKET_CUE, { round, end: 1, shooter: 7, colorIndex: -1 });
  advance(0.4);
  expect(screen.scoreColor.value).toEqual(new Color(getPlayerLightColor(5)));
});

it("plays the board and rim separately on a quick bank shot", async () => {
  const hoop = HOOPS[1];
  const bounce = vi.spyOn(audioManager, "playBounceSound");
  onTestFinished(() => bounce.mockRestore());
  sync.broadcastSoundEvent.mockClear();
  let equipment!: ReturnType<typeof useEquipment>;
  let physics!: ReturnType<typeof useRapier>;
  function Court() {
    equipment = useEquipment();
    physics = useRapier();
    return (
      <>
        <BasketballHoop hoop={hoop} />
        <Basketballs />
      </>
    );
  }
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <EquipmentProvider>
      <Court />
    </EquipmentProvider>,
  );
  advance(0);
  const ball = equipment.bodyRefs.current[0]!;
  equipment.releaseFromRack(0);
  equipment.ownedEntityIds.current.add(0);
  ball.setBodyType(physics.rapier.RigidBodyType.Dynamic, true);
  ball.setTranslation(
    { x: hoop.faceX - 0.48, y: hoop.rim.y + 0.34, z: hoop.rim.z + 0.2 },
    true,
  );
  ball.setLinvel({ x: 7, y: -1.7, z: 0 }, true);
  for (let i = 1; i <= 10; i++) advance(i / 60);
  expect(bounce.mock.calls.map(([, surface]) => surface)).toEqual([
    "backboard",
    "rim",
  ]);
  expect(
    sync.broadcastSoundEvent.mock.calls.map(([event]) => event.surface),
  ).toEqual(["backboard", "rim"]);
});

it("fits the light to active impacts and keeps it inside the diffuser", () => {
  const board = createBackboardDisplay();
  const light = new RectAreaLight();
  const power = () => light.intensity * light.width * light.height;
  board.hit(-0.4, 0, 2);
  board.update(0, light);
  const single = power();
  const width = light.width;
  expect(light.intensity).toBeGreaterThan(3);
  expect(light.position.x).toBeCloseTo(-0.4);

  board.hit(0.4, 0, 8);
  board.update(0, light);
  expect(light.position.x).toBeCloseTo(0);
  expect(light.width).toBeGreaterThan(width);
  expect(power()).toBeCloseTo(2 * single);
  const blend = new Color(getPlayerColor(2)).lerp(
    new Color(getPlayerColor(8)),
    0.5,
  );
  expect(light.color.r).toBeCloseTo(blend.r);
  expect(light.color.b).toBeCloseTo(blend.b);

  board.clear();
  board.hit(BOARD_WIDTH / 2, BOARD_HEIGHT / 2, 2);
  board.update(0, light);
  expect(light.width).toBeLessThan(width);
  expect(light.position.x + light.width / 2).toBeCloseTo(
    BOARD_WIDTH / 2 - 0.04,
  );
  expect(light.position.y + light.height / 2).toBeCloseTo(
    BOARD_HEIGHT / 2 - 0.04,
  );
  const cornerPower = power();
  board.score(2);
  board.update(0, light);
  expect(power()).toBeGreaterThan(cornerPower);
  expect(light.height).toBeGreaterThan(width);
  board.update(1, light);
  expect(light.position.x).toBeCloseTo(0);
  expect(light.position.y).toBeCloseTo(0);
  board.clear();
  board.update(0, light);
  expect(light.intensity).toBe(0);
});

it.each([30, 144])(
  "lights the actual contact on each board once per owned ball at %i FPS",
  async (fps) => {
    const round = world.epoch("scores");
    const received = vi.fn();
    world.listen(BACKBOARD_CUE, received);
    function Balls() {
      const { registerBody, ownedEntityIds, entityGameData } = useEquipment();
      // A local throw, a recovered peer's shot, a remote replica and a non-ball.
      return [0, 1, 2, 16].map((id, i) => {
        const { faceX, end, rim } = HOOPS[i % 2];
        return (
          <RigidBody
            key={id}
            colliders={false}
            gravityScale={0}
            ref={(body) => {
              registerBody(id, body);
              if (id !== 2) ownedEntityIds.current.add(id);
              if (id === 1)
                entityGameData.current.set(
                  id,
                  shotCredit(1, 7, 1, round, [0, 0], 10),
                );
            }}
            position={[
              faceX - end * 1.1,
              BOARD_Y + 0.21,
              rim.z + (i < 2 ? 0.43 : -0.43),
            ]}
            linearVelocity={[end * 11, 0, 0]}
          >
            <BallCollider args={[BALL_RADIUS]} restitution={0.84} />
          </RigidBody>
        );
      });
    }
    const mount = await createPhysicsScene();
    const { scene, advance } = await mount(
      <EquipmentProvider>
        <BasketballHoop hoop={HOOPS[0]} />
        <Balls />
        <BasketballHoop hoop={HOOPS[1]} />
      </EquipmentProvider>,
    );
    const screens = scene
      .getObjectsByProperty("name", "LED backboard")
      .map((board) => display(board as Mesh));
    for (let frame = 0; frame <= fps * 0.2; frame++) advance(frame / fps);
    expect(received).toHaveBeenCalledTimes(2);
    for (const [i, { end }] of HOOPS.entries()) {
      const screen = screens[i];
      expect(screen.hitCount.value).toBe(1);
      const hit = screen.hits.value[0] as Vector3;
      expect(hit.x).toBeCloseTo(-end * 0.43, 4);
      expect(hit.y).toBeCloseTo(0.21, 4);
      expect(hit.z).toBeCloseTo(1, 1);
      expect(screen.hitColors.value[0]).toEqual(
        new Color(getPlayerColor(i === 0 ? 2 : 10)),
      );
      expect(received).toHaveBeenCalledWith(
        expect.objectContaining({ end, colorIndex: i === 0 ? 2 : 10 }),
        true,
      );
      expect(screen.fillRadius.value).toBe(0);
    }

    // Another player can hit an already lit board. Reject out-of-bounds cues.
    const remote = { round, shooter: 7, end: -1, x: -0.38, y: 0.13 };
    world.receive(BACKBOARD_CUE, remote);
    world.receive(BACKBOARD_CUE, { ...remote, x: 10 });
    world.receive(BACKBOARD_CUE, { ...remote, y: NaN });
    advance(0.3);
    expect(screens[0].hitCount.value).toBe(2);
    expect(screens[0].hitColors.value[0]).toEqual(new Color(getPlayerColor(5)));
    expect(screens[0].hits.value[1].z).toBeLessThan(screens[0].hits.value[0].z);
    advance(1.05);
    expect(screens.map((s) => s.hitCount.value)).toEqual([1, 0]);
    world.reset("scores");
    world.receive(BACKBOARD_CUE, remote);
    advance(1.06);
    expect(screens[0].hitCount.value).toBe(0);
  },
);
