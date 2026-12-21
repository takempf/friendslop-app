// @vitest-environment happy-dom
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { extend, useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useRapier } from "@react-three/rapier";
import {
  AdditiveBlending,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RectAreaLight,
  ShaderMaterial,
  Vector3,
} from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { Doc } from "yjs";
import { RigidBodyType } from "@dimforge/rapier3d-compat";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { createEmptyFrame } from "@/engine/input/actions";
import { InputManager } from "@/engine/input/InputManager";
import {
  BALL_COUNT,
  CHALLENGE_BALL_IDS,
  COURT,
  HOOPS,
  RACK_CENTERS,
  RACK_HEIGHT,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { EquipmentSync } from "@/gameplay/equipment/EquipmentSync";
import { fitsRack } from "@/gameplay/equipment/racks";
import { WorldProps } from "@/gameplay/props/WorldProps";
import { LAB, DROP_RESET, LAB_SCOPE } from "@/constants/lab";
import type { RoomProbe } from "@/world/summit/materials/reflections";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import type { OwnedSnapshot } from "@/gameplay/equipment/replication";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { ChallengeHUD } from "@/games/basketball/challenge/ChallengeHUD";
import {
  ChallengeContext,
  ThreePointChallenge,
} from "@/games/basketball/challenge/challenge";
import { impactTags } from "@/gameplay/impacts/impactSurface";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { TargetingManager } from "@/engine/targeting/TargetingManager";
import {
  interactionPromptElement,
  reticleCircleElement,
  reticleDotElement,
} from "@/ui/hud/reticleCircleElement";
import { Basketballs } from "@/games/basketball/ball/Basketballs";
import { BasketballHoop } from "@/games/basketball/hoop/BasketballHoop";
import { CourtScreens } from "@/games/basketball/displays/CourtScreens";

extend({
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  Group,
  ExtrudeGeometry,
  MeshStandardMaterial,
  InstancedMesh,
  LatheGeometry,
  RectAreaLight,
  PlaneGeometry,
  ShaderMaterial,
});
let input: InputManager;
const remote = new Map<number, OwnedSnapshot>();
const sync = {
  world: new SharedWorld(new Doc()),
  updateMyPresence: vi.fn(),
};
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/gameplay/interactions/WorldSign", () => ({ WorldSign: () => null }));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    sync,
    myColorIndex: 0,
    remoteEntityStates: { current: remote },
    getPlayers: () => new Map([[2, {}]]),
    broadcastSoundEvent: vi.fn(),
  }),
}));

async function setup(side = 0, lab = false) {
  // happy-dom has no layout or rasterizer. Supply the measured boxes
  // and a canvas stub, leaving the real DOM button, UVs and input path intact.
  const ctx = new Proxy({}, { get: () => () => {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.tagName === "SECTION") return new DOMRect(-1600, 0, 1400, 792);
      if (this.tagName === "BUTTON") {
        if (lab) return new DOMRect(-1369, 304, 938, 204);
        const first = this.closest("section")!.querySelector("button") === this;
        return new DOMRect(-1456, first ? 220 : 428, 1112, 164);
      }
      return new DOMRect();
    },
  );
  const dot = (reticleDotElement.current = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  ));
  const ring = (reticleCircleElement.current = document.createElement("div"));
  const prompt = (interactionPromptElement.current =
    document.createElement("span"));
  const frame = createEmptyFrame();
  input = new InputManager([
    {
      id: "keyboard",
      connect: () => () => {},
      reset() {},
      sample(out) {
        Object.assign(out.buttons, frame.buttons);
        out.lookPitch = frame.lookPitch;
        out.lookYaw = frame.lookYaw;
        out.moveX = frame.moveX;
        out.moveY = frame.moveY;
      },
    },
  ]);
  sync.world = new SharedWorld(new Doc());
  onTestFinished(() => {
    remote.clear();
    interactionPromptElement.current = null;
    reticleDotElement.current = reticleCircleElement.current = null;
    vi.restoreAllMocks();
  });
  const mount = await createPhysicsScene();
  const game = new ThreePointChallenge();
  let physics!: ReturnType<typeof useRapier>["world"];
  const station = [LAB.reset, DROP_RESET][side];
  const probe = { uniforms: {}, floor: null } as unknown as RoomProbe;
  let api!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const state = useEquipment();
    const { world } = useRapier();
    useEffect(() => {
      api = state;
      physics = world;
    }, [state, world]);
    useFrame(
      ({ clock }, dt) => input.update(dt, clock.elapsedTime * 1000),
      INPUT_PRIORITY,
    );
    return (
      <>
        <TargetingManager />
        {lab ? (
          <WorldProps active probe={probe} />
        ) : (
          <>
            <CourtScreens />
            <BasketballHoop hoop={HOOPS[side]} />
            <Basketballs />
          </>
        )}
        <FirstPersonPlayer
          active
          spawn={{
            position: lab
              ? [station[0] + 1.8, 1, station[2] + 0.4]
              : [
                  RACK_CENTERS[side] + (side ? -1.2 : 1.2),
                  1,
                  COURT.entryZ + 1.5,
                ],
            yaw: 0,
          }}
        />
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider
            position={[0, -0.1, 0]}
            args={[70, 0.1, 40]}
            restitution={lab ? 0 : 0.84}
          />
        </RigidBody>
        <EquipmentSync />
      </>
    );
  }
  const { advance, camera, scene } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <ChallengeContext value={game}>
          <Fixture />
        </ChallengeContext>
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  const faces = scene.getObjectsByProperty(
    "name",
    lab ? "Physics lab" : "Court controls",
  );
  expect(faces).toHaveLength(2);
  let time = 0;
  function step(dt = 1 / 60) {
    advance((time += dt));
    frame.lookYaw = frame.lookPitch = 0;
  }
  advance(0);
  step(0.2);
  const center = faces[side].getWorldPosition(new Vector3());
  const resetPoint = center.clone();
  if (!lab) resetPoint.y -= 0.14;
  camera.lookAt(resetPoint);
  step();
  expect(api.screens.hovered?.face).toBe(faces[side]);
  const panel = api.screens.hovered!;
  const button = panel.buttonAt(api.screens.pointer)!;
  expect(button.textContent).toBe(lab ? "Reset lab" : "Reset ball racks");
  expect(button.closest("section")!.querySelector("kbd")).toBeNull();
  expect(prompt.textContent).toBe("Focus");
  return {
    api,
    panel,
    button,
    camera,
    center,
    resetPoint,
    step,
    frame,
    dot,
    ring,
    prompt,
    game,
    physics,
    scene,
  };
}

it.each([0, 1])(
  "feeds dedicated balls from court screen %i and lets a made shot settle after cancellation",
  async (side) => {
    const {
      game,
      panel,
      button,
      step,
      frame,
      api,
      center,
      camera,
      physics,
      scene,
    } = await setup(side);
    const hoop = HOOPS[side];
    const base = side * 4;
    remote.set(base, {
      ownerId: 2,
      ownerVersion: 1,
      sequence: 1,
      held: true,
      pos: [0, 1, 0],
      rot: [0, 0, 0, 1],
      vel: [0, 0, 0],
      angvel: [0, 0, 0],
    });
    sync.world.award("initial", "free-play", 1, 2);
    camera.lookAt(center.clone().add(new Vector3(0, 0.13, 0)));
    step();
    const start = panel.buttonAt(api.screens.pointer)!;
    expect(start.textContent).toContain("3-Point Challenge");
    if (side) {
      frame.buttons.interact = true;
      step();
      frame.buttons.interact = false;
      step(0.35);
      expect(api.screens.focused).toBe(true);
    }
    frame.buttons.fire = true;
    step();
    frame.buttons.fire = false;
    step(0.4);
    expect(api.screens.focused).toBe(false);
    expect(game.phase).toBe("ready");
    expect(game.end).toBe(hoop.end);
    expect(start.textContent).toBe("End challenge");
    await vi.waitFor(() =>
      expect(scene.getObjectByName("3PT spot 7")).toBeDefined(),
    );
    await vi.waitFor(() =>
      expect(api.bodyRefs.current[CHALLENGE_BALL_IDS[0]]).toBeTruthy(),
    );
    for (const [i, spot] of game.spots.entries()) {
      const p = scene.getObjectByName(`3PT spot ${i + 1}`)!.position;
      expect([p.x, p.z]).toEqual([spot.x, spot.z]);
    }
    const pillar = scene.getObjectByName("3PT light pillar") as Mesh;
    expect(pillar.position.x).toBe(game.current.x);
    expect(pillar.position.z).toBe(game.current.z);
    expect(pillar.material).toMatchObject({
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    physics.forEachRigidBody((body) => {
      if (body.userData === impactTags.player)
        body.setTranslation(
          { x: game.current.x, y: 1, z: game.current.z },
          true,
        );
    });
    step();
    expect(game.phase).toBe("countdown");
    for (let i = 0; i < 5; i++) step(0.5);
    expect(api.heldEntityRef.current).toBe(-1);
    step(0.5);
    step();
    const id = api.heldEntityRef.current;
    expect(CHALLENGE_BALL_IDS).toContain(id);
    expect(fitsRack(id, base)).toBe(false);
    expect(fitsRack(base, id)).toBe(false);
    expect(api.bodyRefs.current[id]!.isEnabled()).toBe(true);
    expect(api.visualRefs.current[id]).toMatchObject({
      visible: true,
      material: { name: "3PT competition" },
    });
    expect(api.ownedEntityIds.current.has(base)).toBe(false);
    expect(sync.world.getEntities().get(id)).toMatchObject({ held: true });
    camera.lookAt(hoop.rim);
    frame.buttons.chargeThrow = true;
    // Charge to just under half power. Exercise the live trajectory,
    // collider, net and rim crossing without repositioning the ball.
    for (let tick = 0; tick < 70; tick++) step();
    frame.buttons.chargeThrow = false;
    step();
    step();
    expect(game.attempts).toBe(1);
    const ball = api.bodyRefs.current[id]!;
    expect(ball.isDynamic()).toBe(true);
    step(0.5);
    step(0.18);
    expect(api.heldEntityRef.current).toBe(-1);
    step(0.1);
    const next = api.heldEntityRef.current;
    expect(CHALLENGE_BALL_IDS).toContain(next);
    expect(next).not.toBe(id);
    expect(ball.isDynamic()).toBe(true);
    step(0.35);
    expect(game.points).toBe(1);
    expect(sync.world.scores().get(1)).toBe(2);
    button.click();
    step();
    expect(button.textContent).toBe("Racks reset");
    expect(ball.isDynamic()).toBe(true);
    expect(api.heldEntityRef.current).toBe(next);
    // A make should finish bouncing even if the player quits the round.
    for (let i = 0; i < 5; i++) step(0.5);
    expect(ball.isDynamic()).toBe(true);
    expect(api.rackSlots.current[id]).toBe(-1);
    start.click();
    step();
    expect(game.phase).toBe("idle");
    expect(api.heldEntityRef.current).toBe(-1);
    expect(api.rackSlots.current[id]).toBe(-1);
    expect(api.bodyRefs.current[next]!.isEnabled()).toBe(false);
    expect(api.visualRefs.current[next]!.visible).toBe(false);
    expect(api.visualRefs.current[id]!.visible).toBe(true);
    for (let i = 0; i < 90 && ball.isDynamic(); i++) step(0.5);
    expect(ball.isEnabled()).toBe(false);
    expect(api.visualRefs.current[id]!.visible).toBe(false);
    expect(sync.world.getEntities().get(id)?.rackSlot).toBe(id);
    expect(api.ownedEntityIds.current.has(base)).toBe(false);
    await vi.waitFor(() =>
      expect(api.bodyRefs.current[id] === null).toBe(true),
    );
    // A later round can recreate the same network ID with a new body.
    game.begin(hoop);
    step();
    await vi.waitFor(() => expect(api.bodyRefs.current[id]).toBeTruthy());
    for (let i = 0; i < 7; i++) step(0.5);
    expect(api.heldEntityRef.current).toBe(id);
    expect(api.bodyRefs.current[id]!.isEnabled()).toBe(true);
    expect(api.visualRefs.current[id]!.visible).toBe(true);
  },
);

it("walks the seven spots and finishes all 27 shots with the normal charge, refill and flight times", async () => {
  const { game, step, frame, camera, api, scene } = await setup();
  const hud = document.createElement("div");
  const root = createRoot(hud);
  onTestFinished(() => root.unmount());
  root.render(
    <ChallengeContext value={game}>
      <ChallengeHUD charge="Q" />
    </ChallengeContext>,
  );
  const hoop = HOOPS[0];
  game.begin(hoop);
  step();
  await vi.waitFor(() =>
    expect(api.bodyRefs.current[CHALLENGE_BALL_IDS[0]]).toBeTruthy(),
  );
  await vi.waitFor(() => expect(hud.textContent).toContain("Go to 1"));
  for (const id of CHALLENGE_BALL_IDS) {
    expect(api.bodyRefs.current[id]!.isEnabled()).toBe(false);
    expect(api.visualRefs.current[id]!.visible).toBe(false);
  }
  let attempts = 0;
  for (const [i, spot] of game.spots.entries()) {
    await vi.waitFor(() => {
      const pillars = scene.getObjectsByProperty("name", "3PT light pillar");
      expect(pillars).toHaveLength(1);
      const { position, scale } = pillars[0];
      expect([position.x, position.z]).toEqual([spot.x, spot.z]);
      expect([scale.x, scale.z]).toEqual([spot.radius, spot.radius]);
    });
    camera.lookAt(spot.x, 1, spot.z);
    frame.moveY = -1;
    for (let tick = 0; tick < 110; tick++) {
      const eye = api.completedEye.current!;
      if (Math.hypot(eye.x - spot.x, eye.z - spot.z) < 0.1) break;
      step();
    }
    frame.moveY = 0;
    step();
    step();
    expect(game.onSpot).toBe(true);
    if (i === 0) {
      await vi.waitFor(() => expect(hud.textContent).toContain("half power"));
      for (let j = 0; j < 6; j++) step(0.5);
    }
    camera.lookAt(hoop.rim);
    // Approximate release times from the centre of each marker. Walking
    // leaves a small offset and some shots can still bounce off the rim.
    const ticks = [70, 77, 86, 77, 86, 77, 70][i];
    for (let shot = 0; shot < spot.values.length; shot++) {
      for (let wait = 0; wait < 9 && api.heldEntityRef.current < 0; wait++)
        step(0.1);
      expect(CHALLENGE_BALL_IDS, `waiting after shot ${attempts}`).toContain(
        api.heldEntityRef.current,
      );
      expect(api.rackSlots.current.slice(0, BALL_COUNT)).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7,
      ]);
      frame.buttons.chargeThrow = true;
      step();
      step(0.5);
      step(0.5);
      step((ticks - 61) / 60);
      frame.buttons.chargeThrow = false;
      step();
      step();
      expect(game.attempts).toBe(++attempts);
    }
  }
  expect(game.phase).toBe("settling");
  await vi.waitFor(() =>
    expect(scene.getObjectByName("3PT light pillar")).toBeUndefined(),
  );
  for (let j = 0; j < 7; j++) step(0.5);
  expect(game.phase).toBe("result");
  for (const spot of game.spots)
    expect(spot.makes, spot.name).toBeGreaterThan(0);
  expect(sync.world.scores().size).toBe(0);
  expect(api.heldEntityRef.current).toBe(-1);
  const rebounds = () =>
    CHALLENGE_BALL_IDS.filter((id) => api.bodyRefs.current[id]?.isEnabled());
  expect(rebounds().length).toBeGreaterThan(0);
  await vi.waitFor(() => expect(hud.textContent).toContain("Final"));
  expect(hud.textContent).toContain("27 / 27 shots");
  expect(hud.querySelectorAll("li")).toHaveLength(7);
  expect(hud.textContent).toContain(`${game.points} / 40 pts`);
  for (let i = 0; i < 90 && rebounds().length; i++) step(0.5);
  expect(rebounds()).toEqual([]);
  expect(
    [...api.ownedEntityIds.current].every((id) =>
      CHALLENGE_BALL_IDS.includes(id),
    ),
  ).toBe(true);
});

it("shows a remote competition ball without offering a pickup or reusing it for the local round", async () => {
  const { game, api, camera, step, physics } = await setup();
  const id = CHALLENGE_BALL_IDS[1];
  expect(api.bodyRefs.current[id]).toBeNull();
  const origin = camera.position.clone().add(new Vector3(0, 0, 1.2));
  const shot: OwnedSnapshot = {
    ownerId: 2,
    ownerVersion: 1,
    sequence: 1,
    held: false,
    pos: origin.toArray(),
    rot: [0, 0, 0, 1],
    vel: [1, 1, 0],
    angvel: [0, 2, 0],
  };
  remote.set(id, shot);
  step();
  await vi.waitFor(() => expect(api.bodyRefs.current[id]).toBeTruthy());
  camera.lookAt(origin);
  step();
  step();
  expect(game.phase).toBe("idle");
  expect(api.visualRefs.current[id]!.visible).toBe(true);
  expect(
    origin.distanceTo(api.bodyRefs.current[id]!.translation()),
  ).toBeLessThan(0.001);
  expect(api.grabCandidateRef.current).toBe(-1);
  // Simulate simultaneous rounds using the entire reserve. Even with all
  // eight free-play balls on their racks, wait for a competition ball.
  for (const other of CHALLENGE_BALL_IDS)
    if (other !== id) remote.set(other, { ...shot, pos: [other, 2, 3] });
  game.begin(HOOPS[0]);
  physics.forEachRigidBody((body) => {
    if (body.userData === impactTags.player)
      body.setTranslation({ x: game.current.x, y: 1, z: game.current.z }, true);
  });
  for (let i = 0; i < 7; i++) step(0.5);
  expect(game.waitingForBall).toBe(true);
  expect(api.heldEntityRef.current).toBe(-1);
  expect(api.ownedEntityIds.current.size).toBe(0);
  const available = CHALLENGE_BALL_IDS[2];
  remote.set(available, { ...shot, sequence: 2, rackSlot: available });
  step();
  expect(game.waitingForBall).toBe(false);
  expect(api.heldEntityRef.current).toBe(available);
  expect(api.ownedEntityIds.current.has(id)).toBe(false);
  remote.set(id, { ...shot, sequence: 2, rackSlot: id });
  step();
  expect(api.visualRefs.current[id]!.visible).toBe(false);
  expect(api.bodyRefs.current[id]!.isEnabled()).toBe(false);
});

it("plays with every regular ball in use and clears an unfinished charge at the buzzer", async () => {
  const { game, api, physics, step, frame, camera } = await setup();
  const hoop = HOOPS[0];
  game.begin(hoop);
  step();
  await vi.waitFor(() =>
    expect(api.bodyRefs.current[CHALLENGE_BALL_IDS[0]]).toBeTruthy(),
  );
  physics.forEachRigidBody((body) => {
    if (body.userData === impactTags.player)
      body.setTranslation({ x: game.current.x, y: 1, z: game.current.z }, true);
  });
  for (let id = 0; id < BALL_COUNT; id++) {
    remote.set(id, {
      ownerId: id + 2,
      ownerVersion: 1,
      sequence: 1,
      held: true,
      pos: [id, 1, 0],
      rot: [0, 0, 0, 1],
      vel: [0, 0, 0],
      angvel: [0, 0, 0],
    });
  }
  for (let i = 0; i < 7; i++) step(0.5);
  const id = api.heldEntityRef.current;
  expect(CHALLENGE_BALL_IDS).toContain(id);
  expect(game.waitingForBall).toBe(false);
  camera.lookAt(hoop.rim);
  // A suspended frame skips wall time on the same clock as the player's input.
  step(69);
  expect(game.seconds).toBe(1);
  frame.buttons.chargeThrow = true;
  step();
  step(0.5);
  step(0.1);
  expect(game.phase).toBe("result");
  expect(api.heldEntityRef.current).toBe(-1);
  frame.buttons.chargeThrow = false;
  step();
  expect(game.attempts).toBe(0);
  expect(api.bodyRefs.current[id]!.isEnabled()).toBe(false);
  expect(api.ownedEntityIds.current).toEqual(new Set([id]));
});

it.each([0, 1])(
  "focuses lab terminal %i without resetting, then resets only the shared lab on click",
  async (side) => {
    const { camera, center, step, frame, prompt, button, panel } = await setup(
      side,
      true,
    );
    sync.world.award("initial", "basket", 1, 2);
    const normal = panel.face.getWorldDirection(new Vector3());
    expect(normal.y).toBeCloseTo(Math.sin(LAB.screenTilt), 5);
    expect(normal.x).toBeCloseTo(Math.cos(LAB.screenTilt), 5);
    frame.buttons.interact = true;
    step();
    frame.buttons.interact = false;
    step(0.35);
    expect(prompt.textContent).toBe("Back");
    expect(camera.position.x).toBeGreaterThan(center.x);
    expect(camera.position.z).toBeCloseTo(center.z, 4);
    expect(center.clone().project(camera).x).toBeCloseTo(0, 4);
    expect(center.clone().project(camera).y).toBeCloseTo(0, 4);
    expect(camera.getWorldDirection(new Vector3()).dot(normal)).toBeCloseTo(
      -1,
      5,
    );
    expect(sync.world.epoch(LAB_SCOPE)).toBe("initial");
    frame.buttons.fire = true;
    step();
    expect(button.textContent).toBe("Lab reset");
    const epoch = sync.world.epoch(LAB_SCOPE);
    expect(epoch).not.toBe("initial");
    step();
    expect(sync.world.epoch(LAB_SCOPE)).toBe(epoch);
    expect(sync.world.scores().get(1)).toBe(2);
  },
);

it.each([0, 1])(
  "routes a direct click on screen %i to both racks, preserving local and remote grips",
  async (side) => {
    const { api, button, camera, center, resetPoint, step, frame, prompt } =
      await setup(side);
    // Pick up the ball nearest the screen using normal interactions.
    const held = side ? 4 : 3;
    camera.lookAt(...RACK_SLOT_POSITIONS[held]);
    step();
    expect(prompt.textContent).toBe("Pick up");
    frame.buttons.interact = true;
    step();
    frame.buttons.interact = false;
    step();
    expect(api.heldEntityRef.current).toBe(held);
    expect(button.closest("section")!.textContent).toContain(
      "Free your hands to play",
    );
    const [x, , z] = RACK_SLOT_POSITIONS[held];
    camera.lookAt(x, RACK_HEIGHT + 0.01, z);
    step();
    expect(prompt.textContent).toBe("Return");
    const snapshot: OwnedSnapshot = {
      ownerId: 2,
      ownerVersion: 3,
      sequence: 4,
      pos: [4, 2, 1],
      rot: [0, 0, 0, 1],
      vel: [1, 0, 0],
      angvel: [0, 2, 0],
    };
    remote.set(7, { ...snapshot, held: true });
    remote.set(6, { ...snapshot, pos: [2, 2, 2] });
    remote.set(1, { ...snapshot, rackSlot: 2 });
    remote.set(2, { ...snapshot, rackSlot: 1 });
    api.releaseFromRack(0);
    api.ownedEntityIds.current.add(0);
    api.ownerVersions.current.set(0, 4);
    api.ownerIds.current.set(0, 1);
    api.entityGameData.current.set(0, { shotId: "old" });
    remote.set(0, { ...snapshot, held: true });
    const loose = api.bodyRefs.current[0]!;
    loose.setBodyType(RigidBodyType.Dynamic, true);
    loose.setTranslation({ x: 0, y: 4, z: 0 }, true);
    loose.setLinvel({ x: 4, y: -3, z: 2 }, true);
    loose.setAngvel({ x: 2, y: 2, z: 2 }, true);
    sync.world.award("initial", "old", 1, 3);

    // A press over the header should neither reset the racks nor toss the ball.
    camera.lookAt(center.clone().add(new Vector3(0, 0.35, 0)));
    frame.buttons.fire = true;
    step();
    expect(api.rackSlots.current[0]).toBe(-1);
    expect(api.heldEntityRef.current).toBe(held);
    frame.buttons.fire = false;
    step();
    camera.lookAt(resetPoint);
    frame.buttons.fire = true;
    step();
    expect(button.textContent).toBe("Racks reset");
    expect(sync.world.scores().get(1)).toBe(3);
    expect(api.heldEntityRef.current).toBe(held);
    expect(api.rackSlots.current[held]).toBe(-1);
    expect(api.rackSlots.current[7]).toBe(-1);
    expect(api.ownedEntityIds.current.has(7)).toBe(false);
    const entities = sync.world.getEntities();
    for (const id of [0, 1, 2, 6]) {
      const home = new Vector3(...RACK_SLOT_POSITIONS[id]);
      const body = api.bodyRefs.current[id]!;
      expect(body.isKinematic()).toBe(true);
      expect(home.distanceTo(body.translation())).toBeLessThan(1e-5);
      const visual = api.visualRefs.current[id]!;
      expect(
        visual.getWorldPosition(new Vector3()).distanceTo(home),
      ).toBeLessThan(1e-5);
      expect(api.entityGameData.current.get(id)).toBeUndefined();
      expect(entities.get(id)).toMatchObject({
        ownerId: 1,
        held: false,
        rackSlot: id,
        vel: [0, 0, 0],
        angvel: [0, 0, 0],
      });
    }
    frame.buttons.fire = false;
    step();
    expect(api.rackSlots.current[6]).toBe(6);
    expect(api.heldEntityRef.current).toBe(held);
  },
);

it("moves the cursor in focus without moving the player, then restores the eye and reticle", async () => {
  const { api, panel, button, camera, center, step, frame, dot, ring, prompt } =
    await setup();
  expect(dot.style.visibility).toBe("hidden");
  expect(ring.style.visibility).toBe("hidden");
  const eye = camera.position.clone();
  const look = camera.quaternion.clone();
  frame.buttons.interact = true;
  step();
  frame.buttons.interact = false;
  step(0.12);
  expect(camera.position.x).toBeGreaterThan(eye.x);
  expect(camera.position.x).toBeLessThan(center.x);
  step(0.25);
  expect(api.screens.focused).toBe(true);
  expect(prompt.textContent).toBe("Back");
  expect(prompt.hasAttribute("data-focused")).toBe(true);
  expect(center.clone().project(camera).x).toBeCloseTo(0, 5);
  const edge = center
    .clone()
    .add(new Vector3(panel.width / 2, 0, 0))
    .project(camera);
  expect(edge.x).toBeCloseTo(0.86, 4);
  const focusedEye = camera.position.clone();
  frame.moveX = 1;
  frame.lookPitch = 0.5;
  step();
  expect(panel.buttonAt(api.screens.pointer)).toBeNull();
  expect(camera.position.distanceTo(focusedEye)).toBeLessThan(1e-6);
  expect(api.completedEye.current!.x).toBeCloseTo(eye.x, 4);
  frame.moveX = 0;
  frame.lookPitch = -0.5;
  frame.buttons.fire = true;
  step();
  // Move off the button before the sampled press reaches its tick.
  frame.lookPitch = 0.5;
  frame.buttons.fire = false;
  step();
  expect(panel.buttonAt(api.screens.pointer)).toBeNull();
  expect(button.textContent).toBe("Racks reset");
  frame.buttons.interact = true;
  step();
  frame.buttons.interact = false;
  step(0.35);
  expect(api.screens.focused).toBe(false);
  expect(prompt.textContent).toBe("Focus");
  expect(prompt.hasAttribute("data-focused")).toBe(false);
  expect(camera.position.distanceTo(eye)).toBeLessThan(0.005);
  expect(camera.quaternion.angleTo(look)).toBeLessThan(1e-5);
  camera.lookAt(center.addScalar(4));
  step();
  expect(api.screens.hovered).toBeNull();
  expect(prompt.textContent).toBe("");
  expect(dot.style.visibility).toBe("");
  expect(ring.style.visibility).toBe("");
});

it("only aims at the visible, reachable front face, including with an offset pointer", async () => {
  const { api, panel, camera, center } = await setup();
  const { screens } = api;
  const cursor = { active: false, x: 0, y: 0 };
  function pick(blocked = false) {
    camera.updateMatrixWorld();
    screens.pick(camera, 4 / 3, cursor, () => blocked);
    return screens.hovered;
  }
  expect(pick(true)).toBeNull();
  camera.position.copy(center).add(new Vector3(0, 0, -1));
  camera.lookAt(center);
  expect(pick()).toBeNull();
  camera.position.z = center.z + 4;
  camera.lookAt(center);
  expect(pick()).toBeNull();
  camera.position.z = center.z + 1;
  const corner = center
    .clone()
    .add(new Vector3(panel.width / 2 - 0.002, panel.height / 2 - 0.002, 0));
  camera.lookAt(corner);
  expect(pick()).toBeNull();
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const offset = center
    .clone()
    .add(new Vector3(-panel.width / 4, panel.height / 4, 0))
    .project(camera);
  cursor.active = true;
  cursor.x = (offset.x * 2) / 3;
  cursor.y = offset.y / 2;
  expect(pick()).toBe(panel);
  expect(screens.pointer.x).toBeCloseTo(0.25);
  expect(screens.pointer.y).toBeCloseTo(0.25);
});

it("fits the entire display at wide and narrow aspects and restores held visuals on interruption", async () => {
  const { api, panel, camera, center } = await setup();
  if (!("aspect" in camera)) throw Error("Expected a perspective camera");
  const { screens } = api;
  const eye = camera.position.clone();
  const held = api.visualRefs.current[0]!;
  screens.capture({ action: "interact", down: true, time: 0 }, "keyboard")!();
  for (const aspect of [21 / 9, 16 / 9, 9 / 16]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    screens.restore(camera, true);
    screens.present(camera, held, 1 / 60, true);
    const edge = center
      .clone()
      .add(new Vector3(panel.width / 2, panel.height / 2, 0))
      .project(camera);
    expect(Math.max(edge.x, edge.y)).toBeCloseTo(0.86, 5);
    expect(held.visible).toBe(false);
  }
  screens.restore(camera, false);
  expect(held.visible).toBe(true);
  expect(screens.hovered).toBeNull();
  expect(screens.focused).toBe(false);
  expect(camera.position.distanceTo(eye)).toBeLessThan(1e-6);
});
