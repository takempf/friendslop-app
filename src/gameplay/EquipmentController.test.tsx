// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PerspectiveCamera } from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { InputManager } from "@/input/InputManager";
import { KeyboardMouseSource } from "@/input/sources/KeyboardMouseSource";
import { aimState } from "@/targeting/aimState";
import { EquipmentProvider, useEquipment } from "./EquipmentContext";
import { EquipmentController } from "./EquipmentController";
import { WorldAction } from "./WorldAction";
import { DISCS, GUNS } from "./equipment";
import type { EquipmentBehaviors } from "./EquipmentBehavior";

// Drive the real component and Rapier body without rendering or a live peer.
const camera = new PerspectiveCamera();
const view = { camera, size: { width: 800, height: 600 } };
type Frame = (state: typeof view, delta: number) => void;
const frames = new Map<number, Frame>();
let input: InputManager;
vi.mock("@react-three/fiber", () => ({
  useFrame: (run: Frame, priority: number) => frames.set(priority, run),
}));
vi.mock("@react-three/rapier", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-three/rapier")>()),
  useAfterPhysicsStep: () => {},
  useRapier: () => ({ rapier: RAPIER }),
}));
vi.mock("@/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/sync/GameSyncProvider", () => ({
  useGameSync: () => ({ myId: 42, remoteEntityStates: { current: new Map() } }),
}));

const id = DISCS[0].id;
const onThrow = vi.fn();
const onInteract = vi.fn();
const throwable = {
  hold: vi.fn(),
  onThrow,
  throwSettings: () => ({
    minThrowSpeed: 4,
    maxThrowSpeed: 20,
    throwArcDeg: 0,
    throwSpinMult: 0,
  }),
};
const behaviors: EquipmentBehaviors = {
  basketball: throwable,
  disc: throwable,
  gun: { hold: vi.fn(), use: vi.fn() },
};
let equipment: ReturnType<typeof useEquipment>;
function Fixture() {
  const state = useEquipment();
  useEffect(() => {
    equipment = state;
  }, [state]);
  return (
    <>
      <WorldAction
        id="test-control"
        position={[0, 0, 0]}
        allowWhileHolding
        onInteract={onInteract}
      />
      <EquipmentController
        active
        behaviors={behaviors}
        lastGroundPos={{ current: [0, 0] }}
      />
    </>
  );
}

function key(code: string, down: boolean) {
  window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
}
function tap(code: string) {
  key(code, true);
  key(code, false);
}
function tick(delta = 1 / 60) {
  input.update(delta);
  for (const [priority, run] of [...frames].sort(([a], [b]) => a - b)) {
    if (priority < 0) run(view, delta);
  }
}

describe("equipment input routing", () => {
  let root: Root;
  let world: RAPIER.World;
  let disconnect: () => void;
  beforeAll(async () => {
    await RAPIER.init();
  });
  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    input = new InputManager([new KeyboardMouseSource()]);
    disconnect = input.connect();
    world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    root = createRoot(document.createElement("div"));
    await act(async () =>
      root.render(
        <EquipmentProvider>
          <Fixture />
        </EquipmentProvider>,
      ),
    );
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    world.createCollider(RAPIER.ColliderDesc.ball(0.2), body);
    equipment.registerBody(id, body);
    equipment.grabCandidateRef.current = id;
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    frames.clear();
    disconnect();
    world.free();
    aimState.targetKind = aimState.targetId = null;
    vi.unstubAllGlobals();
  });

  it.each([30, 60, 120, 144, 240])(
    "handles one pickup and release across variable physics step counts at %i FPS",
    (fps) => {
      let steps = 0;
      for (let frame = 0; frame < fps; frame++) {
        if (frame === 0) {
          tap("KeyE");
          key("KeyQ", true);
        }
        if (frame === fps / 2) key("KeyQ", false);
        tick(1 / fps);
        const totalSteps = Math.floor(((frame + 1) * 60) / fps);
        while (steps < totalSteps) {
          world.step();
          steps++;
        }
      }
      expect(steps).toBe(60);
      expect(equipment.ownerVersions.current.get(id)).toBe(1);
      expect(onThrow).toHaveBeenCalledTimes(1);
      expect(onThrow).toHaveBeenCalledWith(
        expect.objectContaining({ id, chargeRatio: expect.closeTo(0.2, 5) }),
      );
    },
  );

  it("picks up then drops on two taps before one frame", () => {
    tap("KeyE");
    tap("KeyE");
    tick();
    expect(equipment.ownerVersions.current.get(id)).toBe(1);
    expect(equipment.heldEntityRef.current).toBe(-1);
    expect(equipment.bodyRefs.current[id]?.isDynamic()).toBe(true);
    tick();
    expect(equipment.ownerVersions.current.get(id)).toBe(1);
    expect(onThrow).not.toHaveBeenCalled();
  });

  it("dispatches every press to the selected world action without dropping", () => {
    tap("KeyE");
    tick();
    aimState.targetKind = "world-action";
    aimState.targetId = "test-control";
    tap("KeyE");
    tap("KeyE");
    tick();
    tick();
    expect(onInteract).toHaveBeenCalledTimes(2);
    expect(equipment.heldEntityRef.current).toBe(id);
  });

  it("distinguishes charging after pickup from a tap before pickup", () => {
    tap("KeyQ");
    tap("KeyE");
    tick();
    expect(onThrow).not.toHaveBeenCalled();
    expect(equipment.heldEntityRef.current).toBe(id);
    tap("KeyQ");
    tick();
    tick();
    expect(onThrow).toHaveBeenCalledTimes(1);
    expect(equipment.heldEntityRef.current).toBe(-1);
  });

  it("dispatches discrete tool actions in order without advancing time twice", () => {
    const item = GUNS[0].id;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    world.createCollider(RAPIER.ColliderDesc.ball(0.2), body);
    equipment.registerBody(item, body);
    equipment.grabCandidateRef.current = item;
    tap("KeyE");
    tap("KeyB");
    tap("KeyR");
    tap("KeyB");
    tick();
    const use = behaviors.gun.use;
    expect(use).toHaveBeenCalledTimes(3);
    expect(use).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ secondaryPressed: true, delta: 1 / 60 }),
    );
    expect(use).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ reloadPressed: true, delta: 0 }),
    );
    expect(use).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ secondaryPressed: true, delta: 0 }),
    );
  });

  it("discards a pending charge release on menu entry and waits for fresh input", () => {
    tap("KeyE");
    key("KeyQ", true);
    tick();
    key("KeyQ", false);
    input.setGameplayActive(false);
    tap("KeyE");
    tick();
    input.setGameplayActive(true);
    tick();
    expect(onThrow).not.toHaveBeenCalled();
    expect(equipment.heldEntityRef.current).toBe(id);
    tap("KeyQ");
    tick();
    expect(onThrow).toHaveBeenCalledTimes(1);
  });
});
