// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PerspectiveCamera, Vector3 } from "three";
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
import { InputManager } from "@/engine/input/InputManager";
import { KeyboardMouseSource } from "@/engine/input/sources/KeyboardMouseSource";
import { gameConfig } from "@/config";
import { aimState } from "@/engine/targeting/aimState";
import { EquipmentProvider, useEquipment } from "./EquipmentContext";
import { useEquipmentController } from "./EquipmentController";
import { type EquipmentIntent } from "./useEquipmentInput";
import { InputTimeline } from "@/gameplay/player/InputTimeline";
import { PHYSICS_PRIORITY } from "@/engine/physics/frameOrder";
import { PropSession } from "@/gameplay/props/PropSession";
import { SummitProps } from "@/world/summit/props";
import { WorldAction } from "@/gameplay/interactions/WorldAction";
import { EQUIPMENT, GUNS } from "./equipment";
import type { EquipmentBehaviors } from "./EquipmentBehavior";

// Drive the real component and Rapier body without rendering or a live peer.
const camera = new PerspectiveCamera();
const view = { camera, size: { width: 800, height: 600 } };
type Frame = (state: typeof view, delta: number) => void;
const frames = new Map<number, Frame>();
let input: InputManager;
vi.mock("@react-three/fiber", () => ({
  useThree: () => view,
  useFrame: (run: Frame, priority: number) => frames.set(priority, run),
}));
vi.mock("@react-three/rapier", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-three/rapier")>()),
  useRapier: () => ({ rapier: RAPIER, world }),
}));
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({ myId: 42, remoteEntityStates: { current: new Map() } }),
}));

const id = 0;
const onThrow = vi.fn();
const onInteract = vi.fn();
const throwable = {
  aimTargetKind: "hoop",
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
  gun: { aimTargetKind: "shooting-target", hold: vi.fn(), use: vi.fn() },
};
let equipment: ReturnType<typeof useEquipment>;
let stepEquipment: ReturnType<typeof useEquipmentController>;
let elapsedMs: number;
let steps: number;
let world: RAPIER.World;
let props: PropSession | undefined;
const pullTarget = new Vector3(14.1, 1.6, -32);
let timeline: InputTimeline<EquipmentIntent>;
function Fixture({ active = true }: { active?: boolean }) {
  const state = useEquipment();
  const step = useEquipmentController({
    active,
    behaviors,
    lastGroundPos: { current: [0, 0] },
    phase: { current: 0 },
    timeline,
  });
  useEffect(() => {
    equipment = state;
    stepEquipment = step;
  }, [state, step]);
  return (
    <WorldAction
      id="test-control"
      position={[0, 0, 0]}
      allowWhileHolding
      onInteract={onInteract}
    />
  );
}

function key(code: string, down: boolean) {
  const event = new KeyboardEvent(down ? "keydown" : "keyup", { code });
  Object.defineProperty(event, "timeStamp", { value: elapsedMs + 0.01 });
  window.dispatchEvent(event);
}
function tap(code: string) {
  key(code, true);
  key(code, false);
}
function tick(delta = 1 / 60) {
  elapsedMs += delta * 1000;
  input.update(delta, elapsedMs);
  const callbacks = [...frames].sort(([a], [b]) => a - b);
  for (const [priority, run] of callbacks)
    if (priority < PHYSICS_PRIORITY) run(view, delta);
  while (steps < Math.floor((elapsedMs * 60) / 1000 + 1e-7)) {
    props?.before(pullTarget);
    stepEquipment(timeline.consume(), camera.position, 0);
    world.step();
    props?.after(1 / 60, true);
    steps++;
  }
  for (const [priority, run] of callbacks)
    if (priority > PHYSICS_PRIORITY) run(view, delta);
}

it("keeps live equipment on stable wire IDs and ignores retired slots", () => {
  expect(Object.values(EQUIPMENT).map((item) => [item.id, item.kind])).toEqual([
    ...Array.from({ length: 8 }, (_, id) => [id, "basketball"]),
    ...[16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28, 29, 30, 31].map(
      (id) => [id, "gun"],
    ),
    ...Array.from({ length: 27 }, (_, i) => [32 + i, "basketball"]),
  ]);
  expect(GUNS.map((gun) => gun.variant)).toEqual([
    "falcon9",
    "falcon9",
    "dragon",
    "dragon",
    "cmp150",
    "cmp150",
    "b36",
    "b36",
    "kestrel",
    "kestrel",
    "falcon9",
    "dragon",
    "cmp150",
    "b36",
    "kestrel",
  ]);
});

describe("equipment input routing", () => {
  let root: Root;
  let disconnect: () => void;
  beforeAll(async () => {
    await RAPIER.init();
  });
  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    input = new InputManager([new KeyboardMouseSource()]);
    disconnect = input.connect();
    timeline = new InputTimeline<EquipmentIntent>(0);
    input.observe(timeline);
    camera.rotation.set(0, 0, 0);
    camera.updateMatrixWorld();
    elapsedMs = steps = 0;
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
    props?.dispose();
    props = undefined;
    world.free();
    aimState.targetKind = aimState.targetId = null;
    aimState.isManualAiming = false;
    vi.unstubAllGlobals();
  });

  it.each([30, 60, 120, 144, 240])(
    "handles one pickup and release across variable physics step counts at %i FPS",
    (fps) => {
      for (let frame = 0; frame < fps; frame++) {
        if (frame === 0) {
          tap("KeyE");
          key("KeyQ", true);
        }
        if (frame === fps / 2) key("KeyQ", false);
        tick(1 / fps);
      }
      expect(steps).toBe(60);
      expect(equipment.ownerVersions.current.get(id)).toBe(1);
      expect(onThrow).toHaveBeenCalledTimes(1);
      expect(onThrow).toHaveBeenCalledWith(
        expect.objectContaining({ id, chargeRatio: expect.closeTo(0.2, 5) }),
      );
    },
  );

  it("counts every charge tick during a long display frame", () => {
    tap("KeyE");
    key("KeyQ", true);
    tick(0.2);
    tick(0.3);
    key("KeyQ", false);
    tick();
    expect(onThrow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ chargeRatio: expect.closeTo(0.2, 6) }),
    );
  });

  it("caps a long hold at full power without firing early", () => {
    tap("KeyE");
    key("KeyQ", true);
    for (let i = 0; i < 7; i++) tick(0.5);
    expect(onThrow).not.toHaveBeenCalled();
    key("KeyQ", false);
    tick();
    expect(onThrow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ chargeRatio: 1 }),
    );
  });

  it("defers a short pickup to physics and preserves its target", () => {
    tap("KeyE");
    tick(0.004);
    expect(equipment.heldEntityRef.current).toBe(-1);
    equipment.grabCandidateRef.current = -1;
    tick(0.031);
    expect(equipment.heldEntityRef.current).toBe(id);
    expect(equipment.ownerVersions.current.get(id)).toBe(1);
  });

  it("keeps a ball in hand if another player filled its targeted slot during a queued return", () => {
    tap("KeyE");
    tick();
    aimState.targetKind = "rack";
    aimState.targetIndex = id;
    tap("KeyE");
    tick(0.004);
    equipment.rackSlots.current[1] = id;
    aimState.targetIndex = 1;
    tick(0.02);
    expect(equipment.heldEntityRef.current).toBe(id);
    expect(equipment.rackSlots.current.slice(0, 2)).toEqual([-1, id]);
    tap("KeyE");
    tick();
    expect(equipment.heldEntityRef.current).toBe(-1);
    expect(equipment.rackSlots.current.slice(0, 2)).toEqual([1, id]);
    aimState.targetIndex = -1;
  });

  it("keeps release aim through a display frame with no physics step", () => {
    tap("KeyE");
    key("KeyQ", true);
    tick();
    key("KeyQ", false);
    tick(0.004);
    expect(onThrow).not.toHaveBeenCalled();
    camera.rotation.y = Math.PI / 2;
    tick(0.05);
    expect(onThrow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        direction: expect.objectContaining({
          x: expect.closeTo(0, 5),
          z: expect.closeTo(-1, 5),
        }),
      }),
    );
  });

  it("throws along the gathered ball's trailing direction while turning", () => {
    tap("KeyE");
    key("KeyQ", true);
    tick();
    camera.rotation.y = 0.2;
    camera.updateMatrixWorld();
    tick();
    const held = equipment.heldPose.current.direction.clone();
    expect(held.x).toBeLessThan(0);
    expect(held.x).toBeGreaterThan(-0.1);
    key("KeyQ", false);
    tick();
    const release = onThrow.mock.calls[0][0].direction;
    expect(release.x).toBeLessThan(held.x);
    expect(release.x).toBeGreaterThan(-Math.sin(0.2));
    expect(release).toEqual(equipment.heldPose.current.direction);
    expect(equipment.bodyRefs.current[id]?.linvel().x).toBeCloseTo(
      release.x * (4 + (16 * 2) / 150),
      5,
    );
  });

  it("cancels a queued drop when another player takes the item", () => {
    tap("KeyE");
    key("KeyQ", true);
    tick();
    tap("KeyE");
    key("KeyQ", false);
    tick(0.004);
    equipment.heldEntityRef.current = -1;
    equipment.ownedEntityIds.current.delete(id);
    tick(0.05);
    expect(onThrow).not.toHaveBeenCalled();
    expect(equipment.heldEntityRef.current).toBe(-1);
    expect(equipment.ownedEntityIds.current.has(id)).toBe(false);
  });

  it("drops a charged item without starting a throw or carrying charge into the next pickup", () => {
    tap("KeyE");
    key("KeyQ", true);
    tick(0.2);
    tap("KeyE");
    tick();
    key("KeyQ", false);
    tick();
    expect(onThrow).not.toHaveBeenCalled();
    tap("KeyE");
    tap("KeyQ");
    tick(0.1);
    expect(onThrow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ chargeRatio: 0 }),
    );
    expect(equipment.ownerVersions.current.get(id)).toBe(2);
  });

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
    tick(0.004);
    expect(onInteract).not.toHaveBeenCalled();
    aimState.targetKind = aimState.targetId = null;
    tick(0.08);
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

  function click() {
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      value: document.body,
    });
    for (const type of ["mousedown", "mouseup"]) {
      const event = new MouseEvent(type, { button: 0 });
      Object.defineProperty(event, "timeStamp", { value: elapsedMs + 0.01 });
      window.dispatchEvent(event);
    }
    Reflect.deleteProperty(document, "pointerLockElement");
  }
  function takeCrate() {
    const scene = new SummitProps(RAPIER, world);
    const session = (props = new PropSession(
      scene,
      null,
      42,
      equipment.heldPropRef,
    ));
    const index = scene.parts.findIndex((p) => p.model === "crate");
    aimState.targetKind = "prop";
    aimState.targetId = "prop:pull:" + index;
    equipment.worldActions.current.set(aimState.targetId, () =>
      session.grab(index),
    );
    tap("KeyE");
    tick();
    expect(equipment.heldEntityRef.current).toBe(-1);
    expect(equipment.heldPropRef.current?.id).toBe(index);
    aimState.targetKind = aimState.targetId = null;
    return scene.parts[index].body;
  }

  it("drops a prop during a charge without triggering a nearby terminal or throwing on release", () => {
    const body = takeCrate();
    key("KeyQ", true);
    tick(0.1);
    expect(body.linvel().z).toBeGreaterThan(1);
    aimState.targetKind = "world-action";
    aimState.targetId = "test-control";
    tap("KeyE");
    tick();
    expect(onInteract).not.toHaveBeenCalled();
    expect(equipment.heldPropRef.current).toBeNull();
    expect(body.linvel().z).toBeCloseTo(0);
    expect(body.linvel().y).toBeLessThan(0);
    key("KeyQ", false);
    tick();
    expect(body.linvel().z).toBeCloseTo(0);
    expect(onThrow).not.toHaveBeenCalled();
  });

  it("tosses forward from an unfinished pull at the click's heading", () => {
    const body = takeCrate();
    tick(0.05);
    expect(body.linvel().z).toBeGreaterThan(1);
    click();
    tick(0.004);
    camera.rotation.y = Math.PI / 2;
    camera.updateMatrixWorld();
    tick();
    expect(equipment.heldPropRef.current).toBeNull();
    expect(body.linvel().x).toBeCloseTo(0);
    expect(body.linvel().z).toBeCloseTo(-9, 1);
    expect(body.linvel().y).toBeLessThan(0);
    expect(onThrow).not.toHaveBeenCalled();
  });

  it("holds a prop until Q release and launches on a charged arc", () => {
    const body = takeCrate();
    key("KeyQ", true);
    tick(0.5);
    tick(0.5);
    tick(0.25);
    expect(equipment.heldPropRef.current).not.toBeNull();
    key("KeyQ", false);
    tick();
    expect(equipment.heldPropRef.current).toBeNull();
    expect(body.linvel().y).toBeCloseTo(5.5 - 9.81 / 60, 1);
    expect(body.linvel().z).toBeCloseTo(-11 * Math.cos(Math.PI / 6), 1);
    expect(onThrow).not.toHaveBeenCalled();
  });

  it("sends a click through the basketball's normal release and scoring path", () => {
    tap("KeyE");
    tick();
    click();
    tick();
    expect(onThrow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id, chargeRatio: 0.5 }),
    );
    expect(equipment.bodyRefs.current[id]!.linvel().z).toBeCloseTo(-12);
  });
  it("keeps the shared controller trigger available for charging a prop", () => {
    const body = takeCrate();
    let pressed = true;
    input.registerSource({
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.buttons.fire = frame.buttons.chargeThrow = pressed;
      },
    });
    tick();
    tick(0.25);
    expect(equipment.heldPropRef.current).not.toBeNull();
    pressed = false;
    tick();
    expect(equipment.heldPropRef.current).toBeNull();
    expect(body.linvel().y).toBeGreaterThan(2);
  });

  function targetGun() {
    const item = GUNS[0].id;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    world.createCollider(RAPIER.ColliderDesc.ball(0.2), body);
    equipment.registerBody(item, body);
    equipment.grabCandidateRef.current = item;
  }

  it("fires once for an aliased trigger tap between steps", () => {
    targetGun();
    let trigger = true;
    input.registerSource({
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.buttons.fire = frame.buttons.chargeThrow = trigger;
      },
    });
    tap("KeyE");
    tick(0.004);
    trigger = false;
    tick(0.004);
    expect(behaviors.gun.use).not.toHaveBeenCalled();
    tick(0.08);
    const calls = vi.mocked(behaviors.gun.use!).mock.calls.map(([ctx]) => ctx);
    expect(calls.map((c) => c.tick)).toEqual([1, 2, 3, 4, 5]);
    expect(calls.filter((c) => c.firePressed)).toHaveLength(1);
    expect(calls[0].firePressed).toBe(true);
    expect(calls.every((c) => c.delta === 1 / 60)).toBe(true);
    tick();
    expect(behaviors.gun.use).toHaveBeenLastCalledWith(
      expect.objectContaining({ firing: false, firePressed: false }),
    );
  });

  it("preserves a press's ray and uses only known aim on automatic catch-up ticks", () => {
    targetGun();
    tap("KeyE");
    tick();
    const use = vi.mocked(behaviors.gun.use!);
    use.mockClear();
    key("KeyQ", true);
    aimState.isManualAiming = true;
    tick(0.004);
    expect(use).not.toHaveBeenCalled();
    camera.rotation.y = Math.PI / 2;
    camera.updateMatrixWorld();
    aimState.isManualAiming = false;
    tick(0.05);
    tick();
    const calls = use.mock.calls.map(([ctx]) => ctx);
    expect(calls.map((c) => c.firePressed)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(calls.map((c) => c.manualAim)).toEqual([true, true, true, false]);
    for (const c of calls.slice(0, 3)) expect(c.direction.z).toBeCloseTo(-1, 5);
    expect(calls[3].direction.x).toBeCloseTo(-1, 5);
  });

  it("keeps the target paired with the gun ray when a menu cancels the input timeline", async () => {
    targetGun();
    tap("KeyE");
    tick();
    const use = vi.mocked(behaviors.gun.use!);
    const old = { ...aimState };
    const auto = gameConfig.autoAimMouse;
    try {
      gameConfig.autoAimMouse = true;
      Object.assign(aimState, {
        targetKind: "shooting-target",
        targetIndex: 2,
        screenX: 0.08,
      });
      tick();
      const aimed = use.mock.lastCall![0];
      expect(aimed.direction.x).toBeGreaterThan(0.01);
      expect(aimed.targetIndex).toBe(2);
      timeline.cancel();
      await act(async () =>
        root.render(
          <EquipmentProvider>
            <Fixture active={false} />
          </EquipmentProvider>,
        ),
      );
      tick();
      const paused = use.mock.lastCall![0];
      expect(paused.direction.distanceTo(aimed.direction)).toBeLessThan(1e-8);
      expect(paused.targetIndex).toBe(2);
      gameConfig.autoAimMouse = false;
      tick();
      expect(use.mock.lastCall![0].targetIndex).toBe(-1);
      expect(use.mock.lastCall![0].direction.x).toBe(0);
    } finally {
      Object.assign(aimState, old);
      gameConfig.autoAimMouse = auto;
    }
  });

  it("eases a hoop correction even on a step before the next view sample", () => {
    tap("KeyE");
    tick();
    const old = { ...aimState };
    const auto = gameConfig.autoAimMouse;
    try {
      gameConfig.autoAimMouse = true;
      Object.assign(aimState, {
        targetKind: "hoop",
        targetIndex: 0,
        targetPoint: new Vector3(2, 0, -10),
      });
      timeline.cancel();
      stepEquipment(timeline.consume(), camera.position, 0);
      const direction = equipment.heldPose.current.get(id)!.direction;
      expect(direction.x).toBeGreaterThan(0);
      expect(direction.x).toBeLessThan(0.012);
    } finally {
      Object.assign(aimState, old);
      gameConfig.autoAimMouse = auto;
    }
  });

  it("keeps a held gun advancing without menu input during a 400 ms hitch", async () => {
    targetGun();
    tap("KeyE");
    tick();
    const use = vi.mocked(behaviors.gun.use!);
    use.mockClear();
    await act(async () =>
      root.render(
        <EquipmentProvider>
          <Fixture active={false} />
        </EquipmentProvider>,
      ),
    );
    key("KeyQ", true);
    tap("KeyR");
    tap("KeyE");
    tick(0.4);
    expect(use).toHaveBeenCalledTimes(24);
    for (const [i, [ctx]] of use.mock.calls.entries()) {
      expect(ctx).toMatchObject({
        tick: i + 2,
        firing: false,
        firePressed: false,
        reloadPressed: false,
        secondaryPressed: false,
      });
    }
  });

  it("cancels a queued shot at menu entry and waits for a held trigger to go neutral", () => {
    targetGun();
    let trigger = false;
    input.registerSource({
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.buttons.fire = frame.buttons.chargeThrow = trigger;
      },
    });
    tap("KeyE");
    tick();
    trigger = true;
    tick(0.004);
    input.setGameplayActive(false);
    tick(0.05);
    input.setGameplayActive(true);
    tick(0.08);
    const use = vi.mocked(behaviors.gun.use!);
    expect(
      use.mock.calls.every(([ctx]) => !ctx.firePressed && !ctx.firing),
    ).toBe(true);
    trigger = false;
    tick();
    trigger = true;
    tick(0.04);
    tick();
    expect(use.mock.calls.filter(([ctx]) => ctx.firePressed)).toHaveLength(1);
  });

  it("dispatches discrete tool actions in order without advancing time twice", () => {
    targetGun();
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
    tick(0.004);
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
