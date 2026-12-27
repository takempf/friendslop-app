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
  Raycaster,
  Texture,
  Vector3,
} from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { Doc } from "yjs";
import { RANGE_MODES, RANGE, RANGE_DESK } from "@/constants/range";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { createEmptyFrame } from "@/engine/input/actions";
import { InputManager } from "@/engine/input/InputManager";
import { reticleCircleElement } from "@/ui/hud/reticleCircleElement";
import { PLATE_SCOPE } from "@/world/summit/plates";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { TargetingManager } from "@/engine/targeting/TargetingManager";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { FiringRange } from "./FiringRange";
import { DistanceMarkers } from "./targets/DistanceMarkers";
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
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    sync,
    remoteEntityStates: { current: new Map() },
    getPlayers: () => new Map(),
  }),
}));
vi.mock("@/gameplay/interactions/WorldSign", () => ({ WorldSign: () => null }));
vi.mock("./RangeEffects", () => ({ RangeEffects: () => null }));
vi.mock("./targets/Targets", () => ({ Targets: () => null }));

it("labels both side walls near the ceiling at the measured distances from the firing line", async () => {
  // Suspense can retry the mount. Inspect only the atlas bound to the signs.
  const atlases = new Map<HTMLCanvasElement, string[]>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      const labels: string[] = [];
      atlases.set(this, labels);
      return {
        fillText(text: string) {
          labels.push(text);
        },
        fillRect() {},
        translate() {},
      } as unknown as ReturnType<HTMLCanvasElement["getContext"]>;
    },
  );
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const mount = await createPhysicsScene();
  const { scene } = await mount(<DistanceMarkers />);
  const signs = scene.getObjectByName("range:distance-markers") as Mesh;
  const atlas = (signs.material as MeshBasicMaterial).map!
    .image as HTMLCanvasElement;
  const labels = atlases
    .get(atlas)!
    .join("")
    .split("m")
    .filter(Boolean)
    .map(Number);
  expect(labels).toEqual([5, 10, 25, 50, 100]);
  const { position } = signs.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    expect(position.getY(i)).toBeGreaterThan(RANGE.ceiling - 2);
    expect(position.getY(i)).toBeLessThan(RANGE.ceiling);
    expect(Math.abs(position.getX(i) - RANGE.x)).toBeGreaterThan(
      RANGE.laneWidth,
    );
  }
  // Read the texture row on each face from inside the range.
  const y = RANGE.ceiling - 1.1;
  for (const [row, metres] of labels.entries()) {
    const z = RANGE.firingLine - metres;
    const pastPier = metres === 25 ? 2 : 0.4;
    for (const side of [-1, 1]) {
      const x = RANGE.x + side * (RANGE.halfWidth - RANGE.pierInset - pastPier);
      const ray =
        metres <= 10
          ? new Raycaster(new Vector3(x, y, z), new Vector3(side, 0, 0))
          : new Raycaster(new Vector3(x, y, z + 1), new Vector3(0, 0, -1));
      const [hit] = ray.intersectObject(signs);
      expect(hit.point.z).toBeCloseTo(z);
      expect(hit.uv!.y).toBeCloseTo(1 - (row + 0.5) / labels.length, 4);
    }
  }
});

it("starts each mode from the counter without firing, displays results and resets practice", async () => {
  const ring = document.createElement("div");
  reticleCircleElement.current = ring;
  onTestFinished(() => {
    reticleCircleElement.current = null;
  });
  const radius = () => parseFloat(ring.style.getPropertyValue("--aim-radius"));
  const ui = document.createElement("div");
  ui.innerHTML = renderToStaticMarkup(<RangeHUD />);
  document.body.append(ui);
  const ammo = ui.querySelector<HTMLElement>("#weapon-readout")!;
  const timer = ui.querySelector<HTMLElement>('[role="timer"]')!;
  const ctx = new Proxy({}, { get: () => () => {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.tagName === "SECTION") return new DOMRect(-1600, 0, 1400, 792);
      if (this.tagName === "BUTTON") {
        const buttons = this.closest("section")!.querySelectorAll("button");
        const index = Array.from<Element>(buttons).indexOf(this);
        return index === 0
          ? new DOMRect(-616, 28, 360, 86)
          : new DOMRect(-1544, 310 + (index - 1) * 122, 1288, 108);
      }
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
        out.moveY = frame.moveY;
        Object.assign(out.buttons, frame.buttons);
      },
    },
  ]);
  const x = RANGE_DESK[0],
    z = RANGE.firingLine + 1.1;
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
            position={[RANGE.x, 0.55, RANGE.firingLine]}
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
  const outlined = vi.spyOn(api.outline, "addMesh");
  const screen = scene.getObjectByName("Firing range")!;
  function aimAtButton(index: number) {
    const u = index === 0 ? 1164 : 700;
    const v = index === 0 ? 71 : 364 + (index - 1) * 122;
    camera.lookAt(
      screen.localToWorld(
        new Vector3((u / 1400 - 0.5) * 1.75, (0.5 - v / 792) * 0.99, 0),
      ),
    );
    step();
    expect(api.screens.hovered?.face).toBe(screen);
    const button = api.screens.hovered!.buttonAt(api.screens.pointer);
    expect(button).toBeTruthy();
    return button!;
  }
  function click() {
    frame.buttons.fire = true;
    step();
    frame.buttons.fire = false;
    step();
  }
  const panel = aimAtButton(1).closest("section")!;
  click();
  expect(panel.textContent).toContain("Pick up a gun");
  expect(ammo.hidden).toBe(true);
  expect(ammo.textContent).toBe("");
  expect(timer.hidden).toBe(true);

  const gun = api.bodyRefs.current[16]!;
  const pickup = { x: x + 0.8, y: 1.4, z: z - 0.7 };
  gun.setTranslation(pickup, true);
  gun.setNextKinematicTranslation(pickup);
  camera.lookAt(new Vector3().copy(pickup));
  outlined.mockClear();
  step();
  const [body, slide, hammer] = api.visualRefs.current[16]!.children;
  expect(outlined.mock.calls.map(([part]) => part)).toEqual([
    body,
    slide,
    hammer,
  ]);
  expect((body as Mesh).material).toMatchObject({ emissiveIntensity: 0 });
  expect(api.outline.mesh.visible).toBe(true);
  step(true);
  step();
  expect(api.heldEntityRef.current).toBe(16);
  expect(api.outline.mesh.visible).toBe(false);
  expect(ammo.hidden).toBe(false);
  expect(ammo.textContent).toBe("8");
  expect(ammo.style.transform).toBe("");
  click();
  expect(ammo.textContent).toBe("7");
  expect(ammo.style.transform).toBe("");
  for (const [i, mode] of RANGE_MODES.entries()) {
    const button = aimAtButton(i + 1);
    expect(button.textContent).toContain(mode.name);
    expect(ammo.hidden).toBe(true);
    // Measure the lowered bore after dwelling, before the close-up.
    step(false, 8 / 60);
    step(false, 0.2);
    const held = api.heldPose.current.get(16)!;
    const bore = new Vector3(0, 0, -1)
      .applyQuaternion(held.rotation)
      .applyQuaternion(camera.quaternion.clone().invert());
    expect(bore.y).toBeLessThan(-0.5);
    if (i === 0) {
      step(true);
      step(false, 0.35);
      expect(api.screens.focused).toBe(true);
    }
    click();
    expect(api.heldEntityRef.current).toBe(16);
    expect(range.mine?.mode).toBe(i);
    expect(range.mine?.shots).toBe(0);
    expect(button.textContent).toContain("Restart");
    expect(timer.textContent).toContain("Start in 3");
    expect(timer.textContent).toContain("Step to the center");
    expect(timer.hidden).toBe(false);
    step(false, 0.4);
    expect(api.screens.focused).toBe(false);
  }
  expect(aimAtButton(0).textContent).toBe("End challenge");
  click();
  expect(range.mine?.status).toBe("aborted");
  aimAtButton(2);
  click();
  for (let i = 0; i < 8; i++) step(false, 0.45);
  expect(timer.textContent).toContain("0 / 20 targets");
  const at = range.mine!.start;
  for (let i = 0; i < 20; i++) {
    const now = at + 0.1 + i * 0.15;
    const origin = range.target(i, now).point.add(new Vector3(0, 0, 1));
    range.shoot(origin, new Vector3(0, 0, -1), 2, now, "falcon9");
    step();
    if (i === 0) {
      expect(timer.textContent).toContain("1 / 20 targets");
      expect(panel.textContent).toContain("20 pts");
    }
  }
  step(false, 0.4);
  expect(timer.textContent).toContain("Moving clear");
  expect(timer.querySelector("strong")!.textContent).toBe("2.95 s");
  expect(panel.textContent).toContain("400 pts");
  expect(panel.textContent).toContain("100% hits");
  expect(aimAtButton(0).textContent).toBe("Reset practice");
  click();
  expect(sync.world.epoch(PLATE_SCOPE)).not.toBe("initial");
  expect(range.mine?.bests[1]).toBeCloseTo(2.95);
  expect(aimAtButton(2).textContent).toContain("2.95 s");
  camera.lookAt(RANGE.x, 1.8, z);
  step();
  const turning = radius();
  for (let i = 0; i < 30; i++) step();
  expect(ammo.textContent).toBe("8");
  const resting = radius();
  expect(resting).toBeLessThan(5);
  expect(turning).toBeGreaterThan(resting);
  frame.moveY = -1;
  for (let i = 0; i < 15; i++) step();
  const moving = radius();
  expect(moving).toBeGreaterThan(turning);
  frame.moveY = 0;
  for (let i = 0; i < 30; i++) step();
  expect(radius()).toBeCloseTo(resting);
  step(true);
  step();
  expect(api.heldEntityRef.current).toBe(-1);
  expect(ammo.hidden).toBe(true);
  expect(ammo.textContent).toBe("");
});
