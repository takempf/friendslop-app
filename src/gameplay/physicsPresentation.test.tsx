// @vitest-environment happy-dom
import { Object3D } from "three";
import { useFrame } from "@react-three/fiber";
import {
  useBeforePhysicsStep,
  RigidBody,
  BallCollider,
  type RapierRigidBody,
} from "@react-three/rapier";
import { createPhysicsScene } from "./test/createPhysicsScene";
import { expect, it, vi, onTestFinished } from "vitest";
import {
  createBannerCloth,
  stepBannerCloth,
  drawBannerCloth,
} from "@/components/3d/Banner/bannerCloth";
import { INPUT_PRIORITY, PHYSICS_STEP } from "./frameOrder";
import { usePhysicsAnimation } from "./usePhysicsAnimation";
import { EquipmentProvider, useEquipment } from "./EquipmentContext";
import { EquipmentSync } from "./EquipmentSync";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { BASE_FOV } from "@/components/3d/PlayerController/fieldOfView";
import { InputManager } from "@/input/InputManager";
import type { OwnedSnapshot } from "./replication";
import { BALL_RADIUS } from "@/constants/basketball";

let input = new InputManager();
const snapshots = new Map<number, OwnedSnapshot>();
vi.mock("@/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/audio/AudioManager", () => ({
  audioManager: { updateListener: vi.fn(), setRoom: vi.fn() },
}));
vi.mock("@/sync/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    sync: {
      updateMyPresence: vi.fn(),
      world: {
        records: () => new Map(),
        setRecord: vi.fn(),
        epoch: () => "test",
        checkpoint: vi.fn(),
      },
    },
    getPlayers: () => new Map([[2, {}]]),
    remoteEntityStates: { current: snapshots },
    queuePresenceUpdate: vi.fn(),
  }),
}));

it("keeps the banner in sync with Rapier across fast, slow and uneven frames", async () => {
  const mount = await createPhysicsScene();
  const cloth = createBannerCloth(-5, 6, 9.7, (2 * 1024) / 558, 2);
  const solve = vi.fn((dt: number) => stepBannerCloth(cloth, dt));
  const draw = vi.fn((alpha: number) => drawBannerCloth(cloth, alpha));

  onTestFinished(() => cloth.geometry.dispose());
  function Fixture() {
    usePhysicsAnimation(solve, draw);
    return null;
  }
  const { advance: render } = await mount(<Fixture />);
  render(PHYSICS_STEP / 2);
  expect(solve).not.toHaveBeenCalled();
  render(PHYSICS_STEP);
  expect(solve).toHaveBeenCalledExactlyOnceWith(PHYSICS_STEP);
  render(PHYSICS_STEP * 1.5);
  expect(solve).toHaveBeenCalledTimes(1);
  const bottom = 624;
  const particle = cloth.particles[bottom];
  const height = () => cloth.geometry.attributes.position.getY(bottom);
  expect(height()).toBeCloseTo((particle.py + particle.y) / 2, 6);
  render(PHYSICS_STEP * 3.5);
  expect(solve).toHaveBeenCalledTimes(3);
  expect(draw).toHaveBeenCalledTimes(4);
  expect(height()).toBeCloseTo((particle.py + particle.y) / 2, 6);

  // Alternate blocks of 120 and 60 FPS. Previously the bottom edge kept
  // oscillating by over 14 cm near ten seconds with this timing.
  let elapsed = 3.5 * PHYSICS_STEP;
  const samples: number[] = [];
  for (let i = 0; i < 800; i++) {
    elapsed += i % 40 < 20 ? 1 / 120 : 1 / 60;
    render(elapsed);
    if (i >= 740) samples.push(height());
  }
  expect(solve).toHaveBeenCalledTimes(603);
  expect(Math.max(...samples) - Math.min(...samples)).toBeLessThan(0.004);
  for (let i = 0; i < 120; i++) {
    elapsed += 1 / 30;
    render(elapsed);
  }
  const uploads = draw.mock.calls.length;
  render(elapsed + 0.1);
  expect(draw).toHaveBeenCalledTimes(uploads);
  expect(height()).toBeCloseTo(particle.y, 6);
});

it("holds the view steady in the menu while remote equipment advances on every tick", async () => {
  const mount = await createPhysicsScene();
  let ball: RapierRigidBody;
  function RemoteBall() {
    const { registerBody } = useEquipment();
    return (
      <RigidBody
        type="kinematicPosition"
        colliders={false}
        ref={(body) => {
          if (body) ball = body;
          registerBody(0, body);
        }}
      >
        <BallCollider args={[0.12]} />
      </RigidBody>
    );
  }
  function Scene({ active }: { active: boolean }) {
    return (
      <EquipmentProvider>
        <FiringRangeProvider>
          <FirstPersonPlayer
            spawn={{ position: [0, 3, 0], yaw: 0 }}
            active={active}
          />
          <RemoteBall />
          <EquipmentSync />
        </FiringRangeProvider>
      </EquipmentProvider>
    );
  }
  const { camera, advance } = await mount(<Scene active />);
  if (!("fov" in camera)) throw Error("Expected a perspective camera");
  advance(0.01);
  advance(0.04);
  expect(camera.fov).toBe(BASE_FOV);
  // Open the menu mid-transition, as when interrupting a sprint.
  camera.fov = 78;
  camera.updateProjectionMatrix();
  const position = camera.position.clone();
  await mount(<Scene active={false} />);
  snapshots.set(0, {
    ownerId: 2,
    ownerVersion: 1,
    sequence: 1,
    pos: [1, 0, 0],
    rot: [0, 0, 0, 1],
    vel: [0, 0, 0],
    angvel: [0, 0, 0],
  });
  onTestFinished(() => snapshots.clear());
  // At 40 ms Rapier has consumed two ticks. The following frames run
  // zero, one, then two steps before the menu closes.
  for (const [seconds, steps] of [
    [0.045, 0],
    [0.055, 1],
    [0.09, 3],
  ]) {
    advance(seconds);
    expect(ball!.translation().x).toBeCloseTo(
      1 - Math.exp(-18 * steps * PHYSICS_STEP),
      6,
    );
    expect(camera.position).toEqual(position);
    expect(camera.fov).toBe(78);
  }
  await mount(<Scene active />);
  advance(0.11);
  expect(camera.fov).toBeGreaterThan(BASE_FOV);
  expect(camera.fov).toBeLessThan(78);
});

it("records the 60 FPS walking and basketball release reference", async () => {
  const mount = await createPhysicsScene();
  let frame = 0;
  const old = input;
  input = new InputManager([
    {
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(out) {
        out.moveY = frame <= 30 ? -1 : 0;
        out.buttons.interact = frame === 1;
        out.buttons.chargeThrow = frame >= 2 && frame < 32;
      },
    },
  ]);
  onTestFinished(() => {
    input = old;
  });
  const release = vi.fn();
  let ball!: RapierRigidBody;
  const visual = new Object3D();
  const mesh = new Object3D();
  visual.add(mesh);
  const id = 0;
  function Fixture() {
    const { registerBody, grabCandidateRef, registerVisual } = useEquipment();
    useBeforePhysicsStep(() => {
      if (frame !== 32) return;
      const p = ball.translation(),
        v = ball.linvel();
      const q = ball.rotation();
      release(
        [
          p.x - camera.position.x,
          p.y - camera.position.y,
          p.z - camera.position.z,
        ],
        [q.x, q.y, q.z, q.w],
        Math.hypot(v.x, v.y, v.z),
      );
    });
    useFrame((_, dt) => {
      // Poll on the nominal boundary. The tiny accumulator offset below
      // belongs to Rapier, not to the timestamp of a gamepad change.
      input.update(dt, frame * (1000 / 60));
      grabCandidateRef.current = id;
    }, INPUT_PRIORITY);
    return (
      <>
        <FirstPersonPlayer spawn={{ position: [0, 3, 0], yaw: 0 }} active />
        <RigidBody
          type="kinematicPosition"
          colliders={false}
          ref={(body) => {
            registerBody(id, body);
            registerVisual(id, body ? mesh : null);
            if (body) ball = body;
          }}
        >
          <BallCollider args={[BALL_RADIUS]} />
        </RigidBody>
      </>
    );
  }
  const { camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  // Poll the initially held stick at the start of the simulated clock.
  advance(0);
  let startZ = 0;
  for (frame = 1; frame <= 32; frame++) {
    // Stay just beyond each step boundary despite floating point rounding.
    advance(frame / 60 + 1e-6);
    if (frame === 1) startZ = camera.position.z;
    if (frame === 31) expect(startZ - camera.position.z).toBeCloseTo(2.5, 4);
  }
  expect(ball.isDynamic()).toBe(true);
  // Relative to the eye, before the first dynamic step. Rapier uses f32.
  const close = (value: number) => expect.closeTo(value, 5);
  expect(release).toHaveBeenCalledExactlyOnceWith(
    [0.000789, -0.153793, -0.7897].map(close),
    [0.987688, 0, 0, -0.156434].map(close),
    close(6.6),
  );
  // Rapier records the previous pose before the release callback. The visual
  // should travel from the handoff pose to the end of the first dynamic tick.
  const start = camera.position.z - 0.7897;
  const end = ball.translation().z;
  expect(visual.position.z).toBeCloseTo(start, 4);
  advance(32.5 / 60);
  expect(visual.position.z).toBeCloseTo((start + end) / 2, 5);
});
