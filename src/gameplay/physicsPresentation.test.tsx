// @vitest-environment happy-dom
import {
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from "three";
import { extend, useFrame } from "@react-three/fiber";
import { createRef, useEffect } from "react";
import { Basketballs } from "@/games/basketball/ball/Basketballs";
import { Guns } from "@/games/firingRange/weapons/Guns";
import { EQUIPMENT, GUNS, LAB_GUNS } from "./equipment/equipment";
import { HANDLING_CUE } from "@/engine/audio/handling";
import {
  useBeforePhysicsStep,
  RigidBody,
  BallCollider,
  CuboidCollider,
  type RapierCollider,
  type RapierRigidBody,
} from "@react-three/rapier";
import { createPhysicsScene } from "./test/createPhysicsScene";
import { expect, it, vi, onTestFinished } from "vitest";
import {
  createBannerCloth,
  stepBannerCloth,
  drawBannerCloth,
} from "./test/bannerCloth";
import {
  INPUT_PRIORITY,
  PHYSICS_STEP,
  PLAYER_PRESENTATION_PRIORITY,
} from "@/engine/physics/frameOrder";
import { reticleCircleElement } from "@/ui/hud/reticleCircleElement";
import { usePhysicsAnimation } from "@/engine/physics/usePhysicsAnimation";
import { EquipmentProvider, useEquipment } from "./equipment/EquipmentContext";
import { EquipmentSync } from "./equipment/EquipmentSync";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import {
  FiringRangeProvider,
  useRangeSession,
} from "@/games/firingRange/FiringRangeProvider";
import { boreY } from "@/games/firingRange/weapons/gunModels";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { BASE_FOV } from "@/gameplay/player/fieldOfView";
import { InputManager } from "@/engine/input/InputManager";
import type { OwnedSnapshot } from "./equipment/replication";
import { BALL_RADIUS, RACK_HEIGHT } from "@/constants/basketball";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { TargetingManager } from "@/engine/targeting/TargetingManager";
import { aimState } from "@/engine/targeting/aimState";

let input = new InputManager();
extend({ Group, Mesh, MeshBasicMaterial, MeshStandardMaterial });
const snapshots = new Map<number, OwnedSnapshot>();
const bounce = vi.hoisted(() => vi.fn());
const checkpoint = vi.hoisted(() => vi.fn());
const emit = vi.hoisted(() => vi.fn());
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: {
    updateListener: vi.fn(),
    setRoom: vi.fn(),
    playBounceSound: bounce,
  },
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    broadcastSoundEvent: vi.fn(),
    sync: {
      updateMyPresence: vi.fn(),
      world: {
        emit,
        records: () => new Map(),
        setRecord: vi.fn(),
        epoch: () => "test",
        checkpoint,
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

it("keeps fractional animation time after a whole tick before step subscriptions", async () => {
  const mount = await createPhysicsScene(1.25 * PHYSICS_STEP);
  const solve = vi.fn(() => true);
  const draw = vi.fn();
  function Fixture() {
    usePhysicsAnimation(solve, draw);
    return null;
  }
  const { advance } = await mount(<Fixture />);
  expect(solve).not.toHaveBeenCalled();
  expect(draw).toHaveBeenCalledTimes(1);
  advance(2.25 * PHYSICS_STEP);
  expect(draw).toHaveBeenLastCalledWith(expect.closeTo(0.25, 6));
  advance(2.75 * PHYSICS_STEP);
  expect(draw).toHaveBeenLastCalledWith(expect.closeTo(0.75, 6));
  expect(solve).toHaveBeenCalledTimes(1);
});

it("snaps to the new eye on respawn and skips the old pose between ticks", async () => {
  const mount = await createPhysicsScene();
  let eyeY = 0;
  function FallingPlayer() {
    const { completedEye } = useEquipment();
    useFrame(() => {
      eyeY = completedEye.current?.y ?? 0;
    });
    return <FirstPersonPlayer spawn={{ position: [0, 1, 0], yaw: 0 }} active />;
  }
  const { advance, camera } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <FallingPlayer />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  let frame = 0;
  function render() {
    advance(++frame / 120 + 1e-6);
  }
  // With no floor, the next tick after falling below -8 resets the body.
  while (eyeY >= -8 + 0.83 && frame < 240) render();
  expect(eyeY).toBeLessThan(-8 + 0.83);
  render();
  render();
  expect(eyeY).toBeCloseTo(1.83, 2);
  expect(camera.position.y).toBeCloseTo(eyeY, 6);
  const spawnEye = eyeY;
  render();
  expect(camera.position.y).toBeCloseTo(spawnEye, 6);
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

it.each([EQUIPMENT[0], GUNS[0], LAB_GUNS[1], LAB_GUNS[2]])(
  "smooths held and dropped $kind $id at 120 Hz and keeps it falling across renders",
  async ({ id, kind }) => {
    let frame = 0;
    let api!: ReturnType<typeof useEquipment>;
    const floor = createRef<RapierCollider>();
    const old = input;
    bounce.mockClear();
    input = new InputManager([
      {
        id: "gamepad",
        connect: () => () => {},
        reset() {},
        sample(out) {
          out.buttons.interact = frame === 1 || frame === 81;
          out.moveY = -1;
          out.buttons.chargeThrow =
            kind === "basketball" && frame >= 61 && frame < 81;
          out.lookYaw = kind === "gun" && frame >= 54 && frame < 80 ? 0.008 : 0;
        },
      },
    ]);
    onTestFinished(() => {
      input = old;
    });
    function Fixture() {
      const equipment = useEquipment();
      useEffect(() => {
        api = equipment;
      }, [equipment]);
      useFrame((_, dt) => {
        input.update(dt, (frame * 1000) / 120);
        equipment.grabCandidateRef.current = id;
      }, INPUT_PRIORITY);
      return (
        <>
          <FirstPersonPlayer spawn={{ position: [0, 6, 0], yaw: 0 }} active />
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider
              ref={floor}
              args={[20, 0.1, 20]}
              position={[0, -0.1, 0]}
            />
          </RigidBody>
          {kind === "basketball" ? <Basketballs /> : <Guns />}
          <EquipmentSync />
        </>
      );
    }
    const mount = await createPhysicsScene(PHYSICS_STEP);
    const scene = () => (
      <EquipmentProvider>
        <FiringRangeProvider>
          <Fixture />
        </FiringRangeProvider>
      </EquipmentProvider>
    );
    const { camera, advance } = await mount(scene());
    const mesh = api.visualRefs.current[id]!;
    const body = api.bodyRefs.current[id]!;
    const samples = [];
    for (frame = 0; frame <= 86; frame++) {
      advance(PHYSICS_STEP + frame / 120 + 1e-7);
      const pos = mesh.getWorldPosition(new Vector3());
      samples.push({
        bodyY: body.translation().y,
        worldY: pos.y,
        relativeY: camera.worldToLocal(pos).y,
        rotation: mesh.parent!.quaternion.clone(),
        held: api.heldEntityRef.current,
        sounds: bounce.mock.calls.length,
      });
    }
    // Dribble or walking bob, measured relative to the moving eye.
    expect(samples[20].held).toBe(id);
    expect(samples[21].bodyY).toBe(samples[20].bodyY);
    const start = samples[20].relativeY;
    const end = samples[22].relativeY;
    expect(samples[21].relativeY).toBeGreaterThan(Math.min(start, end));
    expect(samples[21].relativeY).toBeLessThan(Math.max(start, end));
    if (kind === "basketball") {
      // The preview crosses the floor at frame 55. Only the tick emits audio.
      expect(samples[55].sounds).toBe(0);
      expect(samples[56].sounds).toBe(1);
      expect(samples[80].sounds).toBe(1);
    }
    // Ball gathering or steady pistol turn, halfway between two ticks.
    const first = samples[66].rotation.angleTo(samples[67].rotation);
    const second = samples[67].rotation.angleTo(samples[68].rotation);
    expect(first).toBeGreaterThan(0.001);
    expect(first / second).toBeCloseTo(1, 1);

    // After dropping, Rapier interpolates the visual while the body stays put.
    expect(samples[84].held).toBe(-1);
    expect(samples[85].bodyY).toBe(samples[84].bodyY);
    expect(samples[86].worldY).toBeLessThan(samples[84].worldY);
    expect(samples[85].worldY).toBeCloseTo(
      (samples[84].worldY + samples[86].worldY) / 2,
      5,
    );
    // A parent render after release must not restore the rack's body type.
    expect(body.isDynamic()).toBe(true);
    await mount(scene());
    expect(api.bodyRefs.current[id]).toBe(body);
    expect(body.isDynamic()).toBe(true);
    for (; frame <= 116; frame++) advance(PHYSICS_STEP + frame / 120 + 1e-7);
    expect(body.translation().y).toBeLessThan(samples[86].bodyY - 0.2);
    expect(mesh.getWorldPosition(new Vector3()).y).toBeLessThan(
      samples[86].worldY - 0.2,
    );
    if (kind === "gun") {
      // A lower grip changes the drop time. Compare the body and mesh
      // after the last bounce, not on a particular contact frame.
      for (; frame <= 480 && !body.isSleeping(); frame++)
        advance(PHYSICS_STEP + frame / 120 + 1e-7);
      expect(
        body.collider(0).contactCollider(floor.current!, 0.01),
      ).not.toBeNull();
      expect(mesh.getWorldPosition(new Vector3()).y).toBeCloseTo(
        body.translation().y,
        2,
      );
    }
  },
);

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
    if (frame === 31) expect(startZ - camera.position.z).toBeCloseTo(2.125, 4);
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

it("moves the pickup outline and cursor across a crowded rack when the dot stays on another ball", async () => {
  const mount = await createPhysicsScene();
  const ring = document.createElement("div");
  reticleCircleElement.current = ring;
  onTestFinished(() => {
    reticleCircleElement.current = null;
  });
  let strafe = 0;
  let api!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const equipment = useEquipment();
    useFrame(({ camera }) => {
      // At 30 FPS the displayed eye can move another tick after targeting.
      camera.position.x += strafe;
      camera.updateMatrixWorld();
    }, PLAYER_PRESENTATION_PRIORITY);
    useEffect(() => {
      api = equipment;
    }, [equipment]);
    return (
      <>
        <TargetingManager />
        <Basketballs />
      </>
    );
  }
  const { advance, camera } = await mount(
    <EquipmentProvider>
      <Fixture />
    </EquipmentProvider>,
  );
  const [x, y, z] = EQUIPMENT[2].spawn;
  camera.position.set(x, y + 0.65, z + 0.8);
  camera.lookAt(...EQUIPMENT[0].spawn);
  advance(0);
  advance(0.4);
  expect(api.grabCandidateRef.current).toBe(0);

  // Sweep over the second ball, then pause in the gap between balls.
  camera.lookAt(...EQUIPMENT[1].spawn);
  advance(0.41);
  advance(0.45);
  camera.lookAt(x - 0.145, y, z);
  advance(0.46);
  advance(0.65);
  expect(api.grabCandidateRef.current).toBe(0);

  // The dot is on the left side of the third ball, well off its center.
  camera.lookAt(x - 0.09, y, z);
  advance(0.66);
  advance(0.72);
  expect(api.grabCandidateRef.current).toBe(0);
  advance(0.74);
  expect(api.grabCandidateRef.current).toBe(2);
  expect(api.visualRefs.current[0]!.children[0].visible).toBe(false);
  expect(api.visualRefs.current[2]!.children[0].visible).toBe(true);
  expect(aimState.targetId).toBe("equipment:2");
  advance(1.14);
  const center = new Vector3(x, y, z).project(camera);
  expect(aimState.screenX).toBeCloseTo((center.x * 800) / 1200, 3);

  strafe = 0.08;
  advance(1.14 + 1 / 30);
  const visible = api.visualRefs.current[2]!.getWorldPosition(
    new Vector3(),
  ).project(camera);
  const pixels = ring.style.transform.match(/[-.\d]+px/g)!.map(parseFloat);
  expect(pixels[0]).toBeCloseTo(visible.x * 400, 3);
  expect(pixels[1]).toBeCloseTo(-visible.y * 300, 3);
});

it.each([
  [0, 2, 1],
  [16, 16, 17],
  [18, 19, 18],
  [25, 25, 25],
])(
  "returns equipment %i to empty slot %i after targeting %i and allows a second pickup",
  async (id, slot, first) => {
    const [x, y, z] = EQUIPMENT[id].spawn;
    const ball = EQUIPMENT[id].kind === "basketball";
    const destination = new Vector3(...EQUIPMENT[slot].spawn);
    emit.mockClear();
    const mount = await createPhysicsScene();
    let api!: ReturnType<typeof useEquipment>,
      frame = 0,
      interact = false;
    const old = input;
    checkpoint.mockClear();
    input = new InputManager([
      {
        id: "keyboard",
        connect: () => () => {},
        reset() {},
        sample(out) {
          out.buttons.interact = interact;
        },
      },
    ]);
    onTestFinished(() => {
      input = old;
      snapshots.clear();
      aimState.targetKind = aimState.targetId = null;
    });
    if (id !== slot)
      snapshots.set(slot, {
        ownerId: 2,
        ownerVersion: 1,
        sequence: 1,
        pos: [x, 2, z - 8],
        rot: [0, 0, 0, 1],
        held: true,
        vel: [0, 0, 0],
        angvel: [0, 0, 0],
      });
    function Fixture() {
      const equipment = useEquipment();
      useEffect(() => {
        api = equipment;
      }, [equipment]);
      useFrame(
        (_, dt) => input.update(dt, (frame * 1000) / 60),
        INPUT_PRIORITY,
      );
      return (
        <>
          <TargetingManager />
          <FirstPersonPlayer
            spawn={{ position: [x, 1, z + 1.35], yaw: 0 }}
            active
          />
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider args={[5, 0.1, 5]} position={[x, -0.1, z]} />
            <CuboidCollider args={[2, 0.45, 0.18]} position={[x, 0.45, z]} />
          </RigidBody>
          {ball ? <Basketballs /> : <Guns />}
          <EquipmentSync />
        </>
      );
    }
    const { advance, camera } = await mount(
      <EquipmentProvider>
        <FiringRangeProvider>
          <Fixture />
        </FiringRangeProvider>
      </EquipmentProvider>,
    );
    function step(press = false) {
      interact = press;
      advance(++frame / 60 + 1e-6);
    }
    camera.lookAt(...EQUIPMENT[first].spawn);
    advance(0);
    step();
    step();
    expect(api.grabCandidateRef.current).toBe(first);
    if (first !== id) {
      camera.lookAt(x, y, z);
      step();
      expect(api.grabCandidateRef.current).toBe(first);
      for (let n = 0; n < 5; n++) step();
    }
    expect(api.grabCandidateRef.current).toBe(id);
    const source = new Vector3(x, y, z);
    const visual = api.visualRefs.current[id]!;
    step(true);
    const firstStep = visual.getWorldPosition(new Vector3());
    expect(firstStep.distanceTo(source)).toBeGreaterThan(0);
    expect(firstStep.distanceTo(source)).toBeLessThan(0.08);
    expect(firstStep.distanceTo(api.heldPose.current.position)).toBeLessThan(
      1e-5,
    );
    step();
    const nextStep = visual.getWorldPosition(new Vector3());
    expect(nextStep.distanceTo(source)).toBeGreaterThan(
      firstStep.distanceTo(source),
    );
    expect(nextStep.distanceTo(source)).toBeLessThan(0.25);
    expect(api.heldEntityRef.current).toBe(id);
    expect(api.rackSlots.current[id]).toBe(-1);
    camera.lookAt(destination.x, ball ? RACK_HEIGHT - 0.04 : 0.94, z);
    step();
    expect(aimState.targetId).toBe("rack:" + slot);
    const data = api.entityGameData.current.get(id);
    step(true);
    for (let n = 0; n < 10; n++) step();
    const body = api.bodyRefs.current[id]!;
    expect(api.heldEntityRef.current).toBe(-1);
    expect(api.heldPose.current.get(id)).toBeNull();
    expect(body.isKinematic()).toBe(true);
    expect(body.collider(0).collisionGroups()).toBe(BALL_COLLISION_GROUPS);
    expect(api.rackSlots.current[id]).toBe(slot);
    expect(
      new Vector3().copy(body.translation()).distanceTo(destination),
    ).toBeLessThan(1e-5);
    expect(
      api.visualRefs.current[id]!.getWorldPosition(new Vector3()).distanceTo(
        destination,
      ),
    ).toBeLessThan(1e-5);
    expect(checkpoint).toHaveBeenCalledWith(
      id,
      expect.objectContaining({
        rackSlot: slot,
        held: false,
        vel: [0, 0, 0],
        angvel: [0, 0, 0],
        rot: EQUIPMENT[slot].rackRotation.toArray(),
      }),
    );
    if (!ball) expect(api.entityGameData.current.get(id)).toEqual(data);
    camera.lookAt(destination);
    step();
    step(true);
    step();
    expect(api.heldEntityRef.current).toBe(id);
    expect(api.rackSlots.current[id]).toBe(-1);
    expect(api.ownerVersions.current.get(id)).toBe(2);
    const sounds = emit.mock.calls
      .filter(([scope]) => scope === HANDLING_CUE)
      .map(([, cue]) => cue);
    expect(sounds.map((cue) => cue.action)).toEqual([
      "pickup",
      ball ? "rackBall" : "rackGun",
      "pickup",
    ]);
    expect(sounds[1].at).toEqual(
      destination.toArray().map((v) => expect.closeTo(v, 5)),
    );
  },
);

it("resolves simultaneous returns and replicates the new seat without stacking two balls", async () => {
  let api!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const equipment = useEquipment();
    useEffect(() => {
      api = equipment;
    }, [equipment]);
    return (
      <>
        <Basketballs />
        <EquipmentSync />
      </>
    );
  }
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <EquipmentProvider>
      <Fixture />
    </EquipmentProvider>,
  );
  checkpoint.mockClear();
  onTestFinished(() => snapshots.clear());
  advance(0);
  // Our second ball is already in slot 1. A lower ID also claims it.
  api.ownedEntityIds.current.add(1);
  api.ownerIds.current.set(1, 1);
  api.ownerVersions.current.set(1, 1);
  snapshots.set(0, {
    ownerId: 2,
    ownerVersion: 1,
    sequence: 1,
    held: false,
    rackSlot: 1,
    pos: EQUIPMENT[1].spawn,
    rot: [0, 0, 0, 1],
    vel: [0, 0, 0],
    angvel: [0, 0, 0],
  });
  advance(0.02);
  advance(0.07);
  expect(api.rackSlots.current.slice(0, 2)).toEqual([1, 0]);
  for (const id of [0, 1]) {
    const body = api.bodyRefs.current[id]!;
    expect(body.isKinematic()).toBe(true);
    expect(
      new Vector3()
        .copy(body.translation())
        .distanceTo(new Vector3(...EQUIPMENT[1 - id].spawn)),
    ).toBeLessThan(1e-5);
  }
  expect(checkpoint).toHaveBeenCalledWith(
    1,
    expect.objectContaining({ rackSlot: 0 }),
  );
});

it("fires from the retracted barrel shown between ticks, on the player's side of a thin wall", async () => {
  const id = GUNS.find((g) => g.variant === "dragon")!.id;
  const mount = await createPhysicsScene(),
    previous = input;
  let api!: ReturnType<typeof useEquipment>,
    frame = 0;
  const origin = new Vector3();
  input = new InputManager([
    {
      id: "keyboard",
      connect: () => () => {},
      reset() {},
      sample(out) {
        out.buttons.interact = frame === 1;
        // The tap lands between ticks. The next solve fires the shot.
        out.buttons.fire = frame === 5;
      },
    },
  ]);
  onTestFinished(() => {
    input = previous;
  });
  function Fixture() {
    const equipment = useEquipment(),
      range = useRangeSession();
    useEffect(() => {
      api = equipment;
      const shot = vi
        .spyOn(range, "launch")
        .mockImplementation((_weapon, _id, _eye, muzzle) => {
          origin.copy(muzzle);
        });
      return () => {
        shot.mockRestore();
      };
    }, [equipment, range]);
    useFrame((_, dt) => {
      input.update(dt, (frame * 1000) / 120);
      equipment.grabCandidateRef.current = id;
    }, INPUT_PRIORITY);
    return (
      <>
        <FirstPersonPlayer spawn={{ position: [0, 1, 0], yaw: 0 }} active />
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[2, 2, 0.005]} position={[0, 1, -0.54]} />
          <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} />
        </RigidBody>
        <Guns />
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
  for (frame = 0; frame <= 6; frame++) {
    advance(frame / 120 + 1e-7);
    if (frame < 3) continue;
    const muzzle = api.visualRefs.current[id]!.localToWorld(
      new Vector3(0, boreY, WEAPONS.dragon.muzzleZ),
    );
    expect(muzzle.z).toBeGreaterThan(-0.535);
    expect(muzzle.z).toBeLessThan(-0.35);
    expect(muzzle.x).toBeGreaterThan(0);
    if (frame === 6) expect(origin.distanceTo(muzzle)).toBeLessThan(0.0001);
  }
});

it("reclaims a departed player's half-loaded revolver only after the join grace period", async () => {
  const { id } = GUNS.find((g) => g.variant === "kestrel")!;
  let api!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const equipment = useEquipment();
    useEffect(() => {
      api = equipment;
    }, [equipment]);
    return (
      <>
        <RigidBody
          type="kinematicPosition"
          colliders={false}
          ref={(body) => {
            equipment.registerBody(id, body);
          }}
        >
          <BallCollider args={[0.1]} />
        </RigidBody>
        <EquipmentSync />
      </>
    );
  }
  const mount = await createPhysicsScene();
  const { advance } = await mount(
    <EquipmentProvider>
      <Fixture />
    </EquipmentProvider>,
  );
  let ms = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => ms);
  onTestFinished(() => {
    clock.mockRestore();
    snapshots.clear();
  });
  checkpoint.mockClear();
  const seated = { ammo: 5, spent: 0, chamber: 2 };
  snapshots.set(id, {
    ownerId: 3,
    ownerVersion: 1,
    sequence: 7,
    held: true,
    pos: [0, 1, 0],
    rot: [0, 0, 0, 1],
    vel: [0, 0, 0],
    angvel: [0, 0, 0],
    gameData: {
      ...seated,
      swingPhase: "single",
      swingAt: 3600,
      seated: true,
      lastFire: 3598,
    },
  });
  advance(0.02);
  ms = 3099;
  advance(0.04);
  expect(api.ownerIds.current.get(id)).toBe(3);
  ms = 3101;
  advance(0.06);
  expect(api.ownerIds.current.get(id)).toBe(1);
  expect(api.bodyRefs.current[id]!.isDynamic()).toBe(true);
  expect(api.entityGameData.current.get(id)).toEqual(seated);
  expect(checkpoint).toHaveBeenCalledWith(
    id,
    expect.objectContaining({ held: false, ownerVersion: 2, gameData: seated }),
  );
});
