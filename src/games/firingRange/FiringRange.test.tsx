// @vitest-environment happy-dom
import { useEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { extend, useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import {
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Texture,
  Vector3,
} from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { Doc } from "yjs";
import {
  LANES,
  LANE_TARGETS,
  RANGE,
  RANGE_DESK,
  trialButton,
} from "@/constants/range";
import { EquipmentProvider, useEquipment } from "@/gameplay/EquipmentContext";
import { INPUT_PRIORITY } from "@/gameplay/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { createEmptyFrame } from "@/input/actions";
import { InputManager } from "@/input/InputManager";
import { PLATE_SCOPE } from "@/level/plates";
import { SharedWorld } from "@/sync/SharedWorld";
import { aimState } from "@/targeting/aimState";
import { TargetingManager } from "@/targeting/TargetingManager";
import { FirstPersonPlayer } from "../FirstPersonPlayer";
import { FiringRange } from "./FiringRange";
import { FiringRangeProvider, useRangeSession } from "./FiringRangeProvider";
import { RangeHUD } from "./RangeHUD";
import type { RangeSession } from "./RangeSession";

extend({
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
});
const sync = { world: new SharedWorld(new Doc()) };
let input: InputManager;
vi.mock("@/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/sync/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    sync,
    remoteEntityStates: { current: new Map() },
    getPlayers: () => new Map(),
  }),
}));
vi.mock("@/gameplay/WorldSign", () => ({ WorldSign: () => null }));
vi.mock("./RangeEffects", () => ({ RangeEffects: () => null }));
vi.mock("./Targets", () => ({ Targets: () => null }));

it("routes the physical Start press to the held gun, freezes the timer on impact and resets only practice at the desk", async () => {
  const ui = document.createElement("div");
  ui.innerHTML = renderToStaticMarkup(<RangeHUD />);
  document.body.append(ui);
  const timer = ui.querySelector<HTMLElement>('[role="timer"]')!;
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
  onTestFinished(() => {
    ui.remove();
    vi.restoreAllMocks();
  });
  const frame = createEmptyFrame();
  input = new InputManager([
    {
      id: "keyboard",
      connect: () => () => {},
      reset() {},
      sample(out) {
        Object.assign(out.buttons, frame.buttons);
      },
    },
  ]);
  const lane = 1,
    x = LANES[lane],
    z = RANGE.firingLine + 1.6;
  const mount = await createPhysicsScene();
  let range!: RangeSession, api!: ReturnType<typeof useEquipment>;
  const environment = new Texture();
  function Fixture() {
    const session = useRangeSession(),
      state = useEquipment();
    useEffect(() => {
      range = session;
      api = state;
    }, [session, state]);
    useFrame(
      ({ clock }, dt) => input.update(dt, clock.elapsedTime * 1000),
      INPUT_PRIORITY,
    );
    return (
      <>
        <TargetingManager />
        <FirstPersonPlayer active spawn={{ position: [x, 1, z], yaw: 0 }} />
        <FiringRange active environment={environment} />
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider position={[x, -0.1, z]} args={[5, 0.1, 5]} />
          <CuboidCollider
            position={[x, 0.55, RANGE.firingLine]}
            args={[3.34, 0.55, 0.42]}
          />
        </RigidBody>
      </>
    );
  }
  let time = 0;
  const { advance, camera, scene } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider now={() => performance.timeOrigin / 1000 + time}>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  function step(press = false, dt = 1 / 60) {
    frame.buttons.interact = press;
    advance((time += dt));
  }
  advance(0);
  step(false, 0.2);
  camera.lookAt(...trialButton(lane));
  step();
  expect(aimState.targetId).toBe("range:start:1");
  step(true);
  step();
  expect(ui.textContent).toContain("Pick up a gun");
  expect(timer.hidden).toBe(true);

  const gun = api.bodyRefs.current[16]!;
  const pickup = { x: x + 0.8, y: 1.4, z: z - 0.7 };
  gun.setTranslation(pickup, true);
  gun.setNextKinematicTranslation(pickup);
  camera.lookAt(new Vector3().copy(pickup));
  step();
  step(true);
  step();
  expect(api.heldEntityRef.current).toBe(16);
  camera.lookAt(...trialButton(lane));
  step();
  step(true);
  step();
  expect(api.heldEntityRef.current).toBe(16);
  expect(range.mine?.lane).toBe(lane);
  expect(timer.textContent).toContain("Start in 3");
  expect(timer.hidden).toBe(false);
  for (let i = 0; i < 8; i++) step(false, 0.45);
  expect(timer.textContent).toContain("0 / 2 targets");
  const at = range.mine!.start;
  for (const [i, index] of LANE_TARGETS[lane].entries()) {
    for (const hit of [0, 1]) {
      const now = at + 0.1 + i * 0.3 + hit * 0.15;
      const origin = range.target(index, now).point.add(new Vector3(0, 0, 1));
      range.shoot(origin, new Vector3(0, 0, -1), 2, now, "falcon9");
    }
    step();
    if (i === 0) expect(timer.textContent).toContain("1 / 2 targets");
  }
  step(false, 0.4);
  expect(timer.textContent).toContain("Lane 02 clear");
  expect(timer.querySelector("strong")!.textContent).toBe("0.55 s");

  const screen = scene.getObjectByName("Firing range")!;
  camera.position.set(RANGE_DESK[0] + 1.8, 1.83, RANGE_DESK[2]);
  camera.lookAt(screen.getWorldPosition(new Vector3()));
  camera.updateMatrixWorld();
  api.screens.pick(camera, 4 / 3, { active: false, x: 0, y: 0 }, () => false);
  const button = api.screens.hovered!.buttonAt(api.screens.pointer)!;
  expect(button.textContent).toBe("Reset practice");
  expect(button.closest("section")!.textContent).toContain("0.55 s");
  api.screens.capture({ action: "fire", down: true, time: 0 }, "keyboard")!();
  expect(sync.world.epoch(PLATE_SCOPE)).not.toBe("initial");
  expect(range.mine?.bests[lane]).toBeCloseTo(0.55);
});
