// @vitest-environment happy-dom
import { useEffect } from "react";
import { extend, useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import {
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { Doc } from "yjs";
import { RigidBodyType } from "@dimforge/rapier3d-compat";
import { SharedWorld } from "@/sync/SharedWorld";
import { createEmptyFrame } from "@/input/actions";
import { InputManager } from "@/input/InputManager";
import {
  COURT,
  RACK_CENTERS,
  RACK_HEIGHT,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import { EquipmentProvider, useEquipment } from "@/gameplay/EquipmentContext";
import { EquipmentSync } from "@/gameplay/EquipmentSync";
import { WorldProps } from "@/gameplay/props/WorldProps";
import { LAB, DROP_RESET, LAB_SCOPE } from "@/constants/lab";
import type { RoomProbe } from "@/level/reflections";
import { INPUT_PRIORITY } from "@/gameplay/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import type { OwnedSnapshot } from "@/gameplay/replication";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { TargetingManager } from "@/targeting/TargetingManager";
import {
  interactionPromptElement,
  reticleCircleElement,
  reticleDotElement,
} from "@/components/HUD/Reticle/reticleCircleElement";
import { Basketballs } from "../Basketballs/Basketballs";
import { CourtScreens } from "../CourtScreens/CourtScreens";

extend({
  Mesh,
  Group,
  ExtrudeGeometry,
  MeshStandardMaterial,
  InstancedMesh,
  PlaneGeometry,
  ShaderMaterial,
});
let input: InputManager;
const remote = new Map<number, OwnedSnapshot>();
const sync = {
  world: new SharedWorld(new Doc()),
  updateMyPresence: vi.fn(),
};
vi.mock("@/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/gameplay/WorldSign", () => ({ WorldSign: () => null }));
vi.mock("@/sync/GameSyncProvider", () => ({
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
  // happy-dom has no layout or rasterizer. Supply the two measured boxes
  // and a canvas stub, leaving the real DOM button, UVs and input path intact.
  const ctx = new Proxy({}, { get: () => () => {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.tagName === "SECTION") return new DOMRect(-1600, 0, 1400, 792);
      if (this.tagName === "BUTTON") return new DOMRect(-1369, 304, 938, 204);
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
  const station = [LAB.reset, DROP_RESET][side];
  const probe = { uniforms: {}, floor: null } as unknown as RoomProbe;
  let api!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const state = useEquipment();
    useEffect(() => {
      api = state;
    }, [state]);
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
          <CuboidCollider position={[0, -0.1, 0]} args={[70, 0.1, 40]} />
        </RigidBody>
        <EquipmentSync />
      </>
    );
  }
  const { advance, camera, scene } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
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
  camera.lookAt(center);
  step();
  expect(api.screens.hovered?.face).toBe(faces[side]);
  const panel = api.screens.hovered!;
  const button = panel.buttonAt(api.screens.pointer)!;
  expect(button.textContent).toBe(lab ? "Reset lab" : "Reset ball racks");
  expect(button.closest("section")!.querySelector("kbd")).toBeNull();
  expect(prompt.textContent).toBe("Focus");
  return { api, panel, button, camera, center, step, frame, dot, ring, prompt };
}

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
    const { api, button, camera, center, step, frame, prompt } =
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
    camera.lookAt(center);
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
  frame.lookPitch = 0.32;
  step();
  expect(panel.buttonAt(api.screens.pointer)).toBeNull();
  expect(camera.position.distanceTo(focusedEye)).toBeLessThan(1e-6);
  expect(api.completedEye.current!.x).toBeCloseTo(eye.x, 4);
  frame.moveX = 0;
  frame.lookPitch = -0.32;
  frame.buttons.fire = true;
  step();
  // Move off the button before the sampled press reaches its tick.
  frame.lookPitch = 0.35;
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
