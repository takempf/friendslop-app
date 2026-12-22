// @vitest-environment happy-dom
import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { BallCollider, RigidBody } from "@react-three/rapier";
import { Vector3 } from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import {
  reticleCircleElement,
  reticleDotElement,
} from "@/ui/hud/reticleCircleElement";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { TARGETS } from "@/constants/range";
import { gameConfig } from "@/config";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import {
  FiringRangeProvider,
  useRangeSession,
} from "@/games/firingRange/FiringRangeProvider";
import { SHOT_SCOPE } from "@/gameplay/impacts/events";
import {
  flightPosition,
  MAX_DISTANCE,
} from "@/games/firingRange/ballistics/ballistics";
import { boreY } from "@/games/firingRange/weapons/gunModels";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { InputManager } from "@/engine/input/InputManager";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { aimState } from "@/engine/targeting/aimState";
import { targetingSystem } from "@/engine/targeting/TargetingSystem";
import { TargetingManager } from "@/engine/targeting/TargetingManager";
import { EquipmentProvider, useEquipment } from "./equipment/EquipmentContext";
import { GUNS } from "./equipment/equipment";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { createPhysicsScene } from "./test/createPhysicsScene";

let input: InputManager;
const doc = new Y.Doc();
const world = new SharedWorld(doc);
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: { updateListener: vi.fn(), setRoom: vi.fn() },
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    sync: { world },
    getPlayers: () => new Map(),
    remoteEntityStates: { current: new Map() },
  }),
}));

it("projects the same trailing aim for the HUD, rifle and live round across a device switch", async () => {
  const { id } = GUNS.find((gun) => gun.variant === "dragon")!;
  const x = TARGETS[0].x + 1.25;
  const shots = vi.fn();
  world.listen(SHOT_SCOPE, shots);
  const ring = document.createElement("div");
  reticleCircleElement.current = ring;
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  reticleDotElement.current = dot;
  onTestFinished(() => {
    reticleCircleElement.current = null;
    reticleDotElement.current = null;
    doc.destroy();
  });
  let equipment!: ReturnType<typeof useEquipment>;
  let frame = 0;
  input = new InputManager([
    {
      id: "keyboard",
      connect: () => () => {},
      reset() {},
      sample(out) {
        out.buttons.interact = frame === 1;
        out.buttons.fire = frame === 4 || frame === 66;
        out.lookYaw = frame === 4 ? 0.15 : frame === 10 ? -0.08 : 0;
        out.buttons.aim = frame >= 10 && frame <= 66;
      },
    },
  ]);
  function Fixture() {
    const range = useRangeSession();
    const api = useEquipment();
    useEffect(() => {
      equipment = api;
      range.attach(world, 1, "Player");
      range.setConnected([1]);
      return targetingSystem.registerProvider({
        kind: "shooting-target",
        isActive: (ctx) => ctx.heldEquipmentKind === "gun",
        collect(_ctx, out) {
          out.push({
            id: "face",
            kind: "shooting-target",
            index: 0,
            point: range.target(0, range.stepTime).point,
          });
        },
      });
    }, [api, range]);
    useFrame((_, delta) => {
      input.update(delta, (frame * 1000) / 60);
      if (frame === 3) input.setActiveDevice("gamepad");
    }, INPUT_PRIORITY);
    return (
      <>
        <TargetingManager />
        <FirstPersonPlayer
          spawn={{ position: [x, 0.97, -40], yaw: 0 }}
          active
        />
        <RigidBody
          type="kinematicPosition"
          colliders={false}
          position={[x, 1.8, -41]}
          ref={(body) => api.registerBody(id, body)}
        >
          <BallCollider args={[0.1]} collisionGroups={BALL_COLLISION_GROUPS} />
        </RigidBody>
      </>
    );
  }
  const mount = await createPhysicsScene();
  const { advance, camera, setDpr } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Fixture />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  const tick = () => advance(++frame / 60 + 1e-7);
  advance(0);
  tick();
  expect(equipment.heldEntityRef.current).toBe(id);
  tick();
  expect(aimState.targetId).toBeNull();
  const pose = equipment.heldPose.current;
  expect(pose.direction.x).toBeCloseTo(0, 6);
  tick();
  expect(aimState.targetId).toBe("face");
  expect(pose.direction.x).toBeLessThan(0);
  expect(pose.direction.x).toBeGreaterThan(-0.02);
  tick();
  expect(aimState.targetId).toBeNull();
  expect(input.getActiveDevice()).toBe("keyboard");
  expect(shots).toHaveBeenCalledOnce();
  const { from, velocity } = shots.mock.calls[0][0];
  const axis = new Vector3(0, 0, -1).applyQuaternion(pose.rotation);
  const muzzle = new Vector3(0, boreY, WEAPONS.dragon.muzzleZ)
    .applyQuaternion(pose.rotation)
    .add(pose.position);
  expect(muzzle.distanceTo(new Vector3().fromArray(from))).toBeLessThan(
    0.00001,
  );
  const error = Math.tan(axis.angleTo(new Vector3().fromArray(velocity)));
  expect(error).toBeGreaterThan(0);
  expect(error).toBeLessThanOrEqual(pose.spread);
  expect(pose.spread).toBeGreaterThan(WEAPONS.dragon.restSpread);
  expect(axis.x).toBeGreaterThan(-0.06);
  expect(camera.getWorldDirection(new Vector3()).x).toBeLessThan(-0.14);

  function checkRing() {
    const screen = camera.position.clone().add(pose.direction).project(camera);
    const pixels = ring.style.transform.match(/[-.\d]+px/g)!.map(parseFloat);
    expect(pixels[0]).toBeCloseTo(screen.x * 400, 4);
    expect(pixels[1]).toBeCloseTo(-screen.y * 300, 4);
  }
  checkRing();
  const previous = pose.direction.y;
  advance(4.5 / 60);
  expect(pose.direction.y).toBeGreaterThan(previous);
  checkRing();
  while (frame < 10) tick();
  expect(dot.style.transform).toContain("48px");
  checkRing();
  // Change the projection and drawing buffer while scoped. Once the
  // handling spring settles, a live round should land within the ring in CSS pixels.
  const fov = gameConfig.fov;
  onTestFinished(() => {
    gameConfig.fov = fov;
  });
  gameConfig.fov = 96;
  setDpr(2);
  while (frame < 65) tick();
  expect(pose.spread).toBe(WEAPONS.dragon.restSpread);
  const settledRadius = parseFloat(ring.style.getPropertyValue("--aim-radius"));
  tick();
  checkRing();
  expect(shots).toHaveBeenCalledTimes(2);
  const shot = shots.mock.calls[1][0];
  const origin = new Vector3().fromArray(shot.from);
  const speed = new Vector3().fromArray(shot.velocity);
  const goal = camera.position
    .clone()
    .addScaledVector(pose.direction, MAX_DISTANCE);
  const flight = origin.distanceTo(goal) / speed.length();
  const point = flightPosition(origin, speed, flight, new Vector3()).project(
    camera,
  );
  const [dx, dy] = dot.style.transform.match(/[-.\d]+px/g)!.map(parseFloat);
  const radius = parseFloat(ring.style.getPropertyValue("--aim-radius"));
  const offset = Math.hypot(point.x * 400 - dx, -point.y * 300 - dy);
  expect(offset).toBeGreaterThan(0);
  expect(offset).toBeLessThanOrEqual(settledRadius);
  expect(pose.spread).toBeGreaterThan(WEAPONS.dragon.restSpread);
  expect(radius).toBeGreaterThan(settledRadius);
  tick();
  expect(dot.style.transform).toBe("");
});
