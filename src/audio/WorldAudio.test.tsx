// @vitest-environment happy-dom
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { SharedWorld } from "@/sync/SharedWorld";
import { audioManager } from "./AudioManager";
import { WorldAudio } from "./WorldAudio";

const send = vi.fn();
const doc = new Y.Doc();
const sync = { world: new SharedWorld(doc, send) };
vi.mock("@/sync/GameSyncProvider", () => ({
  useGameSync: () => ({ sync, myId: 42 }),
}));
vi.mock("./AudioManager", () => ({
  audioManager: {
    bindWorld: vi.fn(),
    updateListener: vi.fn(),
    playBump: vi.fn(),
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
  const other = { ...record, owner: 12, time: Date.now() / 1000 };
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
