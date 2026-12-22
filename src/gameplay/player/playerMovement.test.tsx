// @vitest-environment happy-dom
import { useFrame } from "@react-three/fiber";
import {
  CuboidCollider,
  RigidBody,
  useAfterPhysicsStep,
  type RapierRigidBody,
} from "@react-three/rapier";
import { expect, it, vi, onTestFinished } from "vitest";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { gameConfig } from "@/config";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { InputManager } from "@/engine/input/InputManager";
import { KeyboardMouseSource } from "@/engine/input/sources/KeyboardMouseSource";
import { EquipmentProvider } from "@/gameplay/equipment/EquipmentContext";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";

let input: InputManager;
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: { updateListener: vi.fn(), setRoom: vi.fn() },
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    queuePresenceUpdate: vi.fn(),
    remoteEntityStates: { current: new Map() },
  }),
}));

function key(time: number, code: string, down: boolean) {
  const event = new KeyboardEvent(down ? "keydown" : "keyup", { code });
  Object.defineProperty(event, "timeStamp", { value: time });
  window.dispatchEvent(event);
}

async function setup() {
  const mount = await createPhysicsScene();
  const manager = new InputManager([new KeyboardMouseSource()]);
  input = manager;
  const disconnect = manager.connect();
  onTestFinished(disconnect);
  const positions: number[][] = [];
  let player: RapierRigidBody | undefined;
  function Scene({ active }: { active: boolean }) {
    useFrame(
      ({ clock }, delta) => manager.update(delta, clock.elapsedTime * 1000),
      INPUT_PRIORITY,
    );
    useAfterPhysicsStep((world) => {
      if (!player) {
        world.forEachRigidBody((body) => {
          if (body.isDynamic()) {
            player = body;
            // Eliminate the random spawn point before the player lands.
            body.setTranslation({ x: 0, y: 3, z: 0 }, true);
          }
        });
      }
      const { x, y, z } = player!.translation();
      positions.push([x, y, z]);
    });
    return (
      <EquipmentProvider>
        <FiringRangeProvider>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider position={[0, -0.1, 0]} args={[50, 0.1, 50]} />
          </RigidBody>
          <FirstPersonPlayer
            spawn={{ position: [0, 3, 0], yaw: 0 }}
            active={active}
          />
        </FiringRangeProvider>
      </EquipmentProvider>
    );
  }
  const { camera, advance } = await mount(<Scene active />);
  advance(0);
  return {
    camera,
    advance,
    positions,
    manager,
    disconnect,
    setActive: async (active: boolean) => {
      manager.setGameplayActive(active);
      await mount(<Scene active={active} />);
    },
  };
}

// Let the body land, then walk, jump, strafe, toggle sprint, crouch,
// stop and do a full jump. The short hop spans two distinct physics ticks.
const route = [
  [1002, "KeyW", true],
  [1071, "Space", true],
  [1092, "Space", false],
  [1101, "KeyD", true],
  [1199, "KeyD", false],
  [1212, "ShiftLeft", true],
  [1221, "ShiftLeft", false],
  [1352, "KeyC", true],
  [1460, "KeyC", false],
  [1501, "KeyW", false],
  [1610, "Space", true],
  [2210, "Space", false],
] as const;
async function simulate(fps: number, stalls = false) {
  const { positions, advance, disconnect } = await setup();
  let index = 0;
  for (let frame = 1; frame <= fps * 3; frame++) {
    const t = frame / fps;
    if (stalls && ((t > 1.05 && t < 1.18) || (t > 1.32 && t < 1.47))) continue;
    while (index < route.length && route[index][0] <= t * 1000) {
      const [time, code, down] = route[index++];
      key(time, code, down);
    }
    advance(t + 1e-6);
  }
  disconnect();
  expect(positions).toHaveLength(180);
  return positions;
}
it("replays the same movement trajectory across display schedules", async () => {
  const reference = await simulate(60);
  const floor = reference[59][1];
  const apex = (start: number, end: number) =>
    Math.max(...reference.slice(start, end).map((p) => p[1])) - floor;
  // Record the 60 FPS tuning before comparing any other schedule.
  expect(apex(60, 96)).toBeCloseTo(0.18075, 4);
  expect(apex(96, 180)).toBeCloseTo(0.97676, 4);
  expect(reference.at(-1)).toEqual([
    expect.closeTo(0.25043, 4),
    expect.closeTo(floor, 3),
    expect.closeTo(-2.09835, 4),
  ]);
  for (const fps of [30, 60, 120, 144, 240]) {
    for (const stalls of [false, true]) {
      const trajectory = await simulate(fps, stalls);
      const diff = Math.max(
        ...trajectory.map((pos, i) =>
          Math.hypot(...pos.map((coord, j) => coord - reference[i][j])),
        ),
      );
      expect(diff, `${fps} FPS, stalls=${stalls}`).toBeLessThan(0.0001);
    }
  }
});

it("shows look immediately and applies the resolved heading only to eligible ticks", async () => {
  const { camera, advance, positions, manager } = await setup();
  let yaw = 0;
  manager.registerSource({
    id: "gamepad",
    connect: () => () => {},
    reset() {},
    sample(frame) {
      frame.lookYaw = yaw;
    },
  });
  key(1, "KeyW", true);
  advance(0.004);
  yaw = Math.PI / 2;
  advance(0.009);
  expect(positions).toHaveLength(0);
  const turned = camera.quaternion.clone();
  expect(turned.y).toBeCloseTo(Math.SQRT1_2);
  yaw = 0;
  advance(0.018);
  advance(0.034);
  expect(camera.quaternion.angleTo(turned)).toBeCloseTo(0, 6);
  expect(positions[1][0]).toBeCloseTo(-4.25 / 60, 5);
  expect(positions[1][2]).toBeCloseTo(0, 5);
  // A turn seen on the 70 ms frame must not rotate ticks at 50 and 66.7 ms.
  yaw = -Math.PI / 2;
  advance(0.07);
  expect(positions[3][0]).toBeCloseTo((-3 * 4.25) / 60, 5);
  expect(positions[3][2]).toBeCloseTo(0, 5);
  yaw = 0;
  advance(0.084);
  expect(positions[4][2]).toBeCloseTo(-4.25 / 60, 5);
});

it("interpolates the eye between ticks and cancels unsimulated actions on menu entry", async () => {
  const { advance, camera, positions, setActive } = await setup();
  advance(0.5);
  advance(1);
  key(1001, "KeyW", true);
  key(1002, "ShiftLeft", true);
  advance(1.017);
  const steps = positions.length;
  const z = positions.at(-2)![2];
  // 17 ms completes a step with 2% of the next interval left over.
  const distance = positions.at(-1)![2] - z;
  expect(camera.position.z).toBeCloseTo(z + distance * 0.02, 5);
  advance(1.025);
  expect(positions).toHaveLength(steps);
  // The ground contact changes the body's speed slightly during each step.
  expect(distance).toBeCloseTo(-6.375 / 60, 2);
  expect(camera.position.z).toBeCloseTo((z + positions.at(-1)![2]) / 2, 5);
  key(1026, "Space", true);
  key(1027, "KeyD", true);
  advance(1.028);
  const eye = camera.position.clone();
  const rotation = camera.quaternion.clone();
  await setActive(false);
  advance(1.09);
  advance(1.15);
  expect(camera.position).toEqual(eye);
  expect(camera.quaternion.equals(rotation)).toBe(true);
  await setActive(true);
  advance(1.17);
  expect(positions.every((p, i) => i < 61 || p[1] < 1.01)).toBe(true);
  const previous = positions.at(-1)![2];
  key(1171, "KeyW", true);
  advance(1.19);
  expect(positions.at(-1)![2] - previous).toBeCloseTo(-4.25 / 60, 2);
});
it("keeps sprint speed with reduced motion and disables both camera effects", async () => {
  const previous = gameConfig.reduceCameraMotion;
  onTestFinished(() => {
    gameConfig.reduceCameraMotion = previous;
  });
  const { camera, advance, positions } = await setup();
  if (!("fov" in camera)) throw new Error("Expected a perspective camera");
  const base = camera.fov;
  gameConfig.reduceCameraMotion = true;
  key(1, "KeyD", true);
  key(2, "ShiftLeft", true);
  advance(0.017);
  advance(0.034);
  advance(0.051);
  expect(camera.fov).toBe(base);
  expect(camera.rotation.z).toBeCloseTo(0, 8);
  expect(positions[2][0]).toBeCloseTo((2 * 6.375) / 60, 5);
  gameConfig.reduceCameraMotion = false;
  advance(0.068);
  expect(camera.fov).toBeGreaterThan(base);
  expect(camera.rotation.z).toBeLessThan(0);
  expect(positions[3][0] - positions[2][0]).toBeCloseTo(6.375 / 60, 5);
});
