// @vitest-environment happy-dom
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { networkTime } from "@/engine/networking/motion";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { audioManager } from "./AudioManager";
import { WorldAudio } from "./WorldAudio";
import { HANDLING_CUE } from "./handling";

const send = vi.fn();
const doc = new Y.Doc();
const sync = { world: new SharedWorld(doc, send) };
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({ sync, myId: 42 }),
}));
vi.mock("./AudioManager", () => ({
  audioManager: {
    bindWorld: vi.fn(),
    updateListener: vi.fn(),
    playBump: vi.fn(),
    playHandling: vi.fn(),
  },
}));

it("sounds a local gun landing once, sends only that impact and accepts fresh nearby peer contacts", async () => {
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <>
      <WorldAudio />
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[10, 0.2, 10]} position={[0, -0.2, 0]} />
      </RigidBody>
      <RigidBody
        position={[1, 1, 0]}
        colliders={false}
        userData={{ material: "gun" }}
        ccd
      >
        <CuboidCollider args={[0.02, 0.08, 0.12]} mass={0.82} />
      </RigidBody>
      <RigidBody
        position={[-1, 1, 0]}
        colliders={false}
        userData={{ surface: "plywood" }}
      >
        <CuboidCollider args={[0.25, 0.25, 0.25]} />
      </RigidBody>
    </>,
  );
  onTestFinished(() => doc.destroy());
  advance(0);
  for (let i = 1; i <= 45; i++) advance(i / 30);
  expect(audioManager.playBump).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledOnce();
  const [scope, record] = send.mock.calls[0];
  expect(record).toMatchObject({ clip: "clatter", owner: 42 });
  const other = { ...record, owner: 12, time: networkTime() / 1000 };
  for (const invalid of [
    { clip: "rifle" },
    { time: other.time - 2 },
    { at: [100, 0, 0] },
    { at: [NaN, 0, 0] },
    { gain: 200 },
    { pitch: 0 },
  ])
    sync.world.receive(scope, { ...other, ...invalid });
  sync.world.receive(scope, other);
  expect(audioManager.playBump).toHaveBeenCalledTimes(3);
  expect(audioManager.playBump).toHaveBeenLastCalledWith(
    record.at,
    "clatter",
    record.gain,
    record.pitch,
  );
  expect(send).toHaveBeenCalledOnce();
});

it("hears a lab crate touching the floor through the crate itself but not through a wall", async () => {
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <>
      <WorldAudio />
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[5, 0.1, 5]} position={[-20, -0.1, -20]} />
        <CuboidCollider args={[1, 2, 0.1]} position={[-20, 1, -17]} />
      </RigidBody>
      <RigidBody colliders={false} position={[-20, 0.5, -20]}>
        <CuboidCollider args={[0.5, 0.5, 0.5]} />
      </RigidBody>
    </>,
  );
  advance(0);
  advance(0.1);
  const [room] = vi.mocked(audioManager.bindWorld).mock.lastCall!;
  const contact: [number, number, number] = [-20, 0, -20];
  expect(room.blocked([-20, 1.7, -18], contact)).toBe(true);
  expect(room.blocked([-20, 1.7, -18], contact, "collision")).toBe(false);
  expect(room.blocked([-20, 1.7, -15], contact, "collision")).toBe(true);
  expect(room.blocked([-20, 1.7, -18], [-20, 0, -20.9], "collision")).toBe(
    true,
  );
});

it("plays handling locally and accepts nearby releases from peers without echoing them", async () => {
  const document = new Y.Doc();
  const transmit = vi.fn();
  const world = new SharedWorld(document, transmit);
  const old = sync.world;
  sync.world = world;
  onTestFinished(() => {
    sync.world = old;
    document.destroy();
  });
  const mount = await createPhysicsScene();
  await mount(<WorldAudio />);
  const cue = {
    time: networkTime() / 1000,
    at: [0, 1, 0],
    action: "throw",
    strength: 0.7,
  };
  world.emit(HANDLING_CUE, { ...cue, time: cue.time - 3600, action: "pickup" });
  for (const invalid of [
    { action: "explosion" },
    { time: cue.time - 1 },
    { at: [0, 1, -100] },
    { at: [0, NaN, 0] },
    { strength: 2 },
  ])
    world.receive(HANDLING_CUE, { ...cue, ...invalid });
  world.receive(HANDLING_CUE, cue);
  expect(audioManager.playHandling).toHaveBeenCalledTimes(2);
  expect(audioManager.playHandling).toHaveBeenLastCalledWith(
    cue.at,
    "throw",
    0.7,
  );
  expect(transmit).toHaveBeenCalledOnce();
});
