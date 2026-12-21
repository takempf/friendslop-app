// @vitest-environment happy-dom
import { extend, useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import {
  Group,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { interactionPromptElement } from "@/ui/hud/reticleCircleElement";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { InputManager } from "@/engine/input/InputManager";
import { TargetingManager } from "@/engine/targeting/TargetingManager";
import type { RoomProbe } from "@/world/summit/materials/reflections";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { WorldProps } from "./WorldProps";

extend({ Group, InstancedMesh, PlaneGeometry, ShaderMaterial });
let input: InputManager;
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/gameplay/interactions/WorldSign", () => ({ WorldSign: () => null }));
vi.mock("@/gameplay/interactions/ControlScreen", () => ({
  ControlScreen: () => null,
}));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: { updateListener: vi.fn(), setRoom: vi.fn() },
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    getPlayers: () => new Map(),
    remoteEntityStates: { current: new Map() },
  }),
}));

it("keeps a carried crate steady relative to a strafing camera across uneven frames", async () => {
  const mount = await createPhysicsScene();
  const prompt = (interactionPromptElement.current =
    document.createElement("span"));
  onTestFinished(() => {
    interactionPromptElement.current = null;
  });
  let moving = false,
    grabbing = false;
  input = new InputManager([
    {
      id: "keyboard",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.moveX = moving ? -1 : 0;
        frame.buttons.interact = grabbing;
      },
    },
  ]);
  const probe = { uniforms: {}, floor: null } as unknown as RoomProbe;
  let held: ReturnType<typeof useEquipment>["heldPropRef"];
  function Scene() {
    const equipment = useEquipment();
    useFrame(({ clock }, dt) => {
      held = equipment.heldPropRef;
      input.update(dt, clock.elapsedTime * 1000);
    }, INPUT_PRIORITY);
    return (
      <>
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider position={[0, -0.1, -32]} args={[30, 0.1, 10]} />
        </RigidBody>
        <TargetingManager />
        <WorldProps active probe={probe} />
        <FirstPersonPlayer
          active
          spawn={{ position: [14.1, 1, -32], yaw: 0 }}
        />
      </>
    );
  }
  const { scene, camera, advance } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Scene />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  const outline = scene.getObjectByName("Item outline")!;
  const crates = scene.getObjectByName("props:crate") as InstancedMesh;
  advance(0);
  camera.lookAt(14.1, 0.38, -35);
  advance(0.1);
  // Targeting reads the broad phase from the previous physics step.
  advance(0.11);
  expect(prompt.textContent).toBe("Pick up");
  expect(outline.visible).toBe(true);
  expect(crates.instanceColor).toBeNull();
  grabbing = true;
  advance(0.12);
  grabbing = false;
  advance(0.14);
  expect(held!.current?.id).toBe(0);
  expect(prompt.textContent).toBe("");
  expect(outline.visible).toBe(false);
  expect(crates.instanceColor).toBeNull();
  camera.rotation.set(0, 0, 0);
  moving = true;
  const matrix = new Matrix4(),
    position = new Vector3();
  const offsets: number[] = [];
  let seconds = 0.14;
  for (let frame = 0; frame < 320; frame++) {
    // Mix frames with no step, one step and multiple catch-up steps.
    seconds += frame % 35 === 0 ? 1 / 30 : frame % 2 === 0 ? 1 / 120 : 1 / 144;
    advance(seconds);
    if (seconds < 1.6) continue;
    crates.getMatrixAt(0, matrix);
    position.setFromMatrixPosition(matrix);
    offsets.push(position.x - camera.position.x);
  }
  expect(camera.position.x).toBeLessThan(4);
  expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(0.002);
});
