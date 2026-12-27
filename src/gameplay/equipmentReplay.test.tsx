// @vitest-environment happy-dom
import { useFrame } from "@react-three/fiber";
import {
  useBeforePhysicsStep,
  useAfterPhysicsStep,
  RigidBody,
  BallCollider,
  type RapierRigidBody,
} from "@react-three/rapier";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { BASKET_CUE } from "@/games/basketball/scoring";
import { HANDLING_CUE } from "@/engine/audio/handling";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { TouchSource } from "@/engine/input/sources/TouchSource";
import { GamepadSource } from "@/engine/input/sources/GamepadSource";
import { BALL_RADIUS, HOOPS } from "@/constants/basketball";
import { InputManager } from "@/engine/input/InputManager";
import { KeyboardMouseSource } from "@/engine/input/sources/KeyboardMouseSource";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { EquipmentProvider, useEquipment } from "./equipment/EquipmentContext";
import { EquipmentSync } from "./equipment/EquipmentSync";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import type { OwnedSnapshot } from "./equipment/replication";
import { createPhysicsScene } from "./test/createPhysicsScene";

let input: InputManager;
let world: SharedWorld;
const publish = vi.fn();
const broadcast = vi.fn();
const id = 0;
const remote: OwnedSnapshot = {
  ownerId: 2,
  ownerVersion: 3,
  sequence: 1,
  pos: [10, 1, 10],
  rot: [0, 0, 0, 1],
  vel: [0, 0, 0],
  angvel: [0, 0, 0],
  held: false,
};

vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: {
    updateListener: vi.fn(),
    setRoom: vi.fn(),
  },
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    myName: "Player",
    broadcastSoundEvent: broadcast,
    sync: { world, myColorIndex: 10, updateMyPresence: publish },
    getPlayers: () => new Map([[2, {}]]),
    remoteEntityStates: { current: new Map([[id, remote]]) },
    queuePresenceUpdate: vi.fn(),
  }),
}));

const events = [
  [2, "KeyE", true],
  [7, "KeyE", false],
  [18, "KeyQ", true],
  [518, "KeyQ", false],
] as const;

it.each([
  ...[30, 60, 120, 144, 240].flatMap((fps) =>
    ["keyboard", "touch"].map((device) => ({ fps, device })),
  ),
  { fps: 60, device: "gamepad" },
])(
  "releases once and scores one basket at $fps FPS via $device",
  async ({ fps, device }) => {
    publish.mockClear();
    broadcast.mockClear();
    const mount = await createPhysicsScene();
    const owner = new Y.Doc(),
      peer = new Y.Doc();
    const replica = new SharedWorld(peer);
    world = new SharedWorld(owner, (scope, cue) => replica.receive(scope, cue));
    const flash = vi.fn();
    replica.listen(BASKET_CUE, flash);
    const sounds = vi.fn();
    replica.listen(HANDLING_CUE, sounds);
    const observed: OwnedSnapshot[] = [];
    replica.subscribeEntities(() =>
      observed.push(replica.getEntities().get(id)!),
    );
    owner.on("update", (update: Uint8Array) => Y.applyUpdate(peer, update));
    onTestFinished(() => {
      owner.destroy();
      peer.destroy();
    });

    const touch = new TouchSource();
    const buttons = new Set<number>();
    const pad = new GamepadSource({
      getGamepads: () => [
        {
          id: "test",
          mapping: "standard",
          connected: true,
          axes: [],
          buttons: Array.from({ length: 16 }, (_, i) => ({
            pressed: buttons.has(i),
            value: 0,
          })),
        } as unknown as Gamepad,
      ],
    });
    input = new InputManager([
      device === "touch"
        ? touch
        : device === "gamepad"
          ? pad
          : new KeyboardMouseSource(),
    ]);
    onTestFinished(input.connect());

    const released = vi.fn();
    let ball!: RapierRigidBody;
    let tick = 0;
    let wasHeld = false;
    let completedEye: number[] = [];
    function Fixture() {
      const { registerBody, grabCandidateRef, heldPose } = useEquipment();
      useFrame(({ clock }, delta) => {
        input.update(delta, clock.elapsedTime * 1000);
        grabCandidateRef.current = id;
      }, INPUT_PRIORITY);
      useBeforePhysicsStep(() => {
        tick++;
        if (wasHeld && ball.isDynamic()) {
          const v = ball.linvel(),
            q = ball.rotation();
          released(tick, Math.hypot(v.x, v.y, v.z), [q.x, q.y, q.z, q.w]);
        }
        wasHeld = ball.isKinematic();
      });
      useAfterPhysicsStep((physics) => {
        physics.forEachRigidBody((body) => {
          if (body.handle === ball.handle) return;
          const p = body.translation();
          completedEye = [p.x, p.y + 0.83, p.z];
        });
        // Put the released ball above the rim and repeat the crossing to
        // test the production rule independently of shot trajectory tuning.
        if (tick === 40 || tick === 48) {
          ball.setTranslation(
            { ...HOOPS[1].rim, y: HOOPS[1].rim.y + 0.04 },
            true,
          );
          ball.setLinvel({ x: 0, y: -5, z: 0 }, true);
        }
        // The pad poll is 1 µs past the tick boundary in this fixture.
        if (tick !== (device === "gamepad" ? 2 : 1)) return;
        // The old owner's target must not overwrite a pickup in the same step.
        const pose = heldPose.current.get(id)!;
        expect(ball.translation().x).toBeCloseTo(pose.position.x, 5);
      });
      return (
        <>
          <FirstPersonPlayer spawn={{ position: [0, 3, 0], yaw: 0 }} active />
          <RigidBody
            type="kinematicPosition"
            colliders={false}
            ref={(body) => {
              registerBody(id, body);
              if (body) ball = body;
            }}
          >
            <BallCollider args={[BALL_RADIUS]} />
          </RigidBody>
          <EquipmentSync />
        </>
      );
    }
    const { advance } = await mount(
      <EquipmentProvider>
        <FiringRangeProvider>
          <Fixture />
        </FiringRangeProvider>
      </EquipmentProvider>,
    );
    let ms = 0,
      next = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => ms);
    onTestFinished(() => clock.mockRestore());
    advance(0);
    for (let frame = 1; frame <= fps; frame++) {
      ms = (frame * 1000) / fps;
      if (
        (ms > 180 && ms < 370) ||
        (ms > 630 && ms < 860) ||
        (device !== "gamepad" && ms > 480 && ms < 565)
      )
        continue;
      if (device === "gamepad") {
        buttons.clear();
        if (frame === 1) buttons.add(2);
        if (frame >= 2 && frame < 32) buttons.add(7);
      }
      while (next < events.length && events[next][0] <= ms) {
        const [time, code, down] = events[next++];
        if (device === "gamepad") continue;
        if (device === "touch") {
          if (down)
            touch.begin(
              10,
              code === "KeyE" ? "interact" : "chargeThrow",
              0,
              0,
              time,
            );
          else touch.end(10, time);
          continue;
        }
        const event = new KeyboardEvent(down ? "keydown" : "keyup", { code });
        Object.defineProperty(event, "timeStamp", { value: time });
        window.dispatchEvent(event);
      }
      const before = publish.mock.calls.length;
      advance(ms / 1000 + 1e-6);
      expect(publish.mock.calls.length - before).toBeLessThanOrEqual(1);
      if (publish.mock.calls.length > before)
        expect(publish.mock.calls.at(-1)![0].position).toEqual(completedEye);
    }
    expect(tick).toBe(60);
    expect(broadcast).not.toHaveBeenCalled();
    expect(sounds.mock.calls.map(([cue]) => cue.action)).toEqual([
      "pickup",
      "throw",
    ]);
    expect(released).toHaveBeenCalledExactlyOnceWith(
      device === "gamepad" ? 33 : 32,
      expect.closeTo(6.6, 5),
      [0.987688, 0, 0, -0.156434].map((v) => expect.closeTo(v, 5)),
    );
    expect(observed.map((s) => s.held)).toEqual([true, false, false]);
    expect(replica.scores()).toEqual(new Map([[1, 3]]));
    expect(flash).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        shooter: 1,
        colorIndex: 10,
        end: 1,
        points: 3,
      }),
      false,
    );
    expect(observed.at(-1)?.gameData).toBeUndefined();
    expect(publish.mock.calls.length).toBeLessThanOrEqual(20);
    expect(publish.mock.calls[0][0]).toMatchObject({
      position: expect.any(Array),
      rotation: expect.any(Array),
      entityStates: expect.any(Object),
    });
    const shot = observed[1];
    expect(shot).toMatchObject({
      ownerId: 1,
      ownerVersion: 4,
      gameData: { shooter: 1, colorIndex: 10 },
    });
    expect(shot.sequence).toBeGreaterThan(observed[0].sequence!);
    expect(shot.vel[2]).toBeCloseTo(-6.6 * Math.cos(Math.PI / 6), 5);
    expect(shot.angvel[0]).toBeCloseTo(6.6 * 9, 4);
  },
);
