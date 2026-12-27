// @vitest-environment happy-dom
import { RANGE, RANGE_MODES, TARGETS } from "@/constants/range";
import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BallCollider,
  CuboidCollider,
  RigidBody,
  useAfterPhysicsStep,
} from "@react-three/rapier";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { Vector3 } from "three";
import { GunPose } from "./gunPose";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import {
  FiringRangeProvider,
  useRangeSession,
} from "@/games/firingRange/FiringRangeProvider";
import {
  RANGE_SCOPE,
  accuracy,
  type Trial,
  COUNTDOWN,
} from "@/games/firingRange/trials/trials";
import { RangeSession } from "@/games/firingRange/RangeSession";
import { RELOAD_SCOPE, SHOT_SCOPE } from "@/gameplay/impacts/events";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import { TouchSource } from "@/engine/input/sources/TouchSource";
import { GamepadSource } from "@/engine/input/sources/GamepadSource";
import { InputManager } from "@/engine/input/InputManager";
import { KeyboardMouseSource } from "@/engine/input/sources/KeyboardMouseSource";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { recoverSnapshot } from "@/gameplay/equipment/replication";
import { EquipmentSync } from "@/gameplay/equipment/EquipmentSync";
import type { HeldPose } from "@/gameplay/equipment/HeldPose";
import { gameConfig } from "@/config";
import { displayCamera } from "@/engine/rendering/displayCamera";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { GUNS } from "@/gameplay/equipment/equipment";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";

let input: InputManager;
let world: SharedWorld;
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: { updateListener: vi.fn(), setRoom: vi.fn() },
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({
    myId: 1,
    sync: { world, updateMyPresence: vi.fn() },
    getPlayers: () => new Map([[2, {}]]),
    remoteEntityStates: { current: new Map() },
    queuePresenceUpdate: vi.fn(),
  }),
}));

type Key = readonly [ms: number, code: string, down: boolean];
const tap = (ms: number, code: string): Key[] => [
  [ms, code, true],
  [ms + 1, code, false],
];
const burst: Key[] = [
  [18, "KeyQ", true],
  [1018, "KeyQ", false],
  ...tap(1055, "KeyR"),
];
const epochMs = 1_800_000_000_000;
const rates = [20, 30, 60, 120, 144, 240];

async function replay(
  weapon: WeaponId,
  keys: Key[],
  fps: number,
  stalls: boolean,
  trial?: {
    startMs: number;
    armStrength?: number;
    yaw?: number;
    device?: string;
    mode?: number;
    minePosition?: Vector3;
    followTargets?: boolean;
    floor?: boolean;
    afterStep?: (
      tick: number,
      range: RangeSession,
      doc: Y.Doc,
      pose: HeldPose,
    ) => void;
  },
) {
  const mount = await createPhysicsScene();
  const owner = new Y.Doc(),
    peer = new Y.Doc();
  const replica = new SharedWorld(peer);
  world = new SharedWorld(owner, (scope, cue) => replica.receive(scope, cue));
  const effects: string[] = [];
  const effectTimes: number[] = [];
  const directions: Vector3[] = [];
  const origins: Vector3[] = [];
  const reloadActions: number[] = [];
  replica.listen(RELOAD_SCOPE, (cue) => {
    expect(cue.weapon).toBe(weapon);
    reloadActions.push(
      Math.round(((Number(cue.time) * 1000 - epochMs) * 60) / 1000),
    );
  });
  replica.listen(SHOT_SCOPE, (effect) => {
    if (effect && effect.id !== effects.at(-1)) {
      effects.push(String(effect.id));
      effectTimes.push(Number(effect.time));
      if (Array.isArray(effect.from))
        origins.push(new Vector3().fromArray(effect.from));
      if (Array.isArray(effect.velocity))
        directions.push(new Vector3().fromArray(effect.velocity).normalize());
    }
  });
  owner.on("update", (update: Uint8Array) => Y.applyUpdate(peer, update));
  onTestFinished(() => {
    owner.destroy();
    peer.destroy();
  });
  const touch = new TouchSource();
  const pressed = new Set<number>();
  const pad = new GamepadSource({
    getGamepads: () => [
      {
        id: "pad",
        mapping: "standard",
        connected: true,
        axes: [],
        buttons: Array.from({ length: 16 }, (_, i) => ({
          pressed: pressed.has(i),
          value: 0,
        })),
      } as unknown as Gamepad,
    ],
  });
  const device = trial?.device;
  if (device === "mouse") {
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      value: document.body,
    });
    onTestFinished(() => {
      Reflect.deleteProperty(document, "pointerLockElement");
    });
  }
  input = new InputManager([
    device === "touch"
      ? touch
      : device === "gamepad"
        ? pad
        : new KeyboardMouseSource(),
  ]);
  onTestFinished(input.connect());
  const { id } = GUNS.find((g) => g.variant === weapon)!;
  let tick = 0,
    lastAmmo = WEAPONS[weapon].magazine;
  const launches: number[] = [];
  const detonations: number[] = [];
  let finishedAt: number | undefined;
  const melee: number[] = [];
  let maxViewKick = 0;
  const shots: number[] = [],
    reloads: number[] = [];
  function Scene() {
    const range = useRangeSession();
    useEffect(() => {
      range.attach(world, 1, "Player");
      range.setConnected([1, 2]);
      const shoot = range.shoot.bind(range);
      const ray = vi.spyOn(range, "shoot").mockImplementation((...args) => {
        if (args[2] === 1.8) melee.push(tick + 1);
        return shoot(...args);
      });
      return () => {
        ray.mockRestore();
      };
    }, [range]);
    const {
      registerBody,
      bodyRefs,
      heldEntityRef,
      heldPose,
      grabCandidateRef,
      entityGameData,
    } = useEquipment();
    useFrame(({ clock }, delta) => {
      input.update(delta, clock.elapsedTime * 1000);
      grabCandidateRef.current = id;
    }, INPUT_PRIORITY);
    useAfterPhysicsStep((physics) => {
      tick++;
      if (trial && tick === 1) {
        // Settle the shooter in the bay after pickup. Aim at target 0.
        const bay = new Vector3(TARGETS[0].x, 0.97, RANGE.firingLine + 2);
        physics.forEachRigidBody((body) => {
          if (!body.isDynamic()) return;
          body.setTranslation(bay, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          if (!trial.floor) body.setGravityScale(0, true);
        });
        range.start(
          weapon,
          trial.mode ?? 0,
          (epochMs + trial.startMs) / 1000 - COUNTDOWN,
          bay,
        );
      }
      if (trial && range.mine?.status !== "active") finishedAt ??= tick;
      trial?.afterStep?.(tick, range, owner, heldPose.current);
      if (trial?.followTargets && range.run?.status === "active")
        camera.lookAt(range.target(range.run.destroyed, range.stepTime).point);
      const data = entityGameData.current.get(id);
      const ammo = data?.ammo;
      if (data?.mine && lastAmmo > 0) {
        launches.push(tick);
        expect(heldEntityRef.current).toBe(-1);
        const body = bodyRefs.current[id]!;
        expect(body.isDynamic()).toBe(true);
        if (trial?.minePosition) {
          // Keep the mine still so only the moving target can trigger it.
          body.setGravityScale(0, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setTranslation(trial.minePosition, true);
        }
      }
      if (launches.length && !data?.mine && !detonations.length)
        detonations.push(tick);
      if (typeof ammo !== "number") return;
      if (!data?.mine && ammo < lastAmmo) shots.push(tick);
      if (ammo > lastAmmo) reloads.push(tick);
      lastAmmo = ammo;
    });
    return (
      <>
        {trial?.floor && (
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider
              args={[16, 0.25, 16]}
              position={[RANGE.x, -0.25, RANGE.firingLine]}
            />
          </RigidBody>
        )}
        <FirstPersonPlayer
          spawn={{ position: [0, 3, 0], yaw: trial?.yaw ?? 0 }}
          armStrength={trial?.armStrength}
          active
        />
        <RigidBody
          type="kinematicPosition"
          colliders={false}
          ref={(body) => registerBody(id, body)}
        >
          <BallCollider args={[0.1]} />
        </RigidBody>
        <EquipmentSync />
      </>
    );
  }
  const { advance, camera } = await mount(
    <EquipmentProvider>
      <FiringRangeProvider>
        <Scene />
      </FiringRangeProvider>
    </EquipmentProvider>,
  );
  const route = [...tap(2, "KeyE"), ...keys];
  let ms = 0,
    next = 0;
  const origin = vi
    .spyOn(performance, "timeOrigin", "get")
    .mockReturnValue(epochMs);
  const clock = vi.spyOn(performance, "now").mockImplementation(() => ms);
  // The wall clock can drift after sleep. No shot or reload may depend on it.
  const wall = vi
    .spyOn(Date, "now")
    .mockImplementation(() => epochMs + 20_000 + Math.round(ms));
  onTestFinished(() => {
    origin.mockRestore();
    clock.mockRestore();
    wall.mockRestore();
  });
  if (device === "gamepad") pressed.add(2);
  advance(0);
  // Allow a full checkpoint interval after the movement replay’s final shot.
  const seconds = Math.max(
    trial?.followTargets ? 12 : trial?.floor ? 5 : 4,
    Math.ceil((route.at(-1)?.[0] ?? 0) / 1000),
  );
  for (let frame = 1; frame <= fps * seconds; frame++) {
    ms = (frame * 1000) / fps;
    if (
      stalls &&
      ((ms > 120 && ms < 460) ||
        (ms > 890 && ms < 1120) ||
        (ms > 2400 && ms < 2630))
    )
      continue;
    while (next < route.length && route[next][0] <= ms) {
      const [time, code, down] = route[next++];
      if (device === "gamepad") {
        const button = code === "KeyE" ? 2 : 7;
        if (down) pressed.add(button);
        else pressed.delete(button);
        continue;
      }
      if (device === "touch") {
        if (down)
          touch.begin(
            14,
            code === "KeyE" ? "interact" : "chargeThrow",
            300,
            290,
            time,
          );
        else touch.end(14, time);
        continue;
      }
      if (device === "mouse" && code === "KeyQ") {
        const mouse = new MouseEvent(down ? "mousedown" : "mouseup", {
          button: 0,
        });
        Object.defineProperty(mouse, "timeStamp", { value: time });
        window.dispatchEvent(mouse);
        continue;
      }
      const event = new KeyboardEvent(down ? "keydown" : "keyup", { code });
      Object.defineProperty(event, "timeStamp", { value: time });
      window.dispatchEvent(event);
    }
    camera.updateMatrixWorld();
    advance(ms / 1000 + 1e-6);
    // A peer joining on the seating tick must recover that round even if
    // the owner disconnects before the next presence update.
    if (weapon === "b36" && reloads.at(-1) === tick)
      expect(replica.getEntities().get(id)?.gameData?.ammo).toBe(lastAmmo);
    if (weapon === "kestrel" && reloads.at(-1) === tick) {
      const saved = replica.getEntities().get(id)!;
      const recovered = recoverSnapshot(saved, 2);
      expect(recovered.held).toBe(false);
      expect(recovered.gameData).toMatchObject({
        ammo: lastAmmo,
        spent: 0,
        chamber: shots.length % 6,
      });
      expect(recovered.gameData).not.toHaveProperty("swingPhase");
    }
    const view = displayCamera(camera);
    if (view !== camera)
      maxViewKick = Math.max(
        maxViewKick,
        view.quaternion.angleTo(camera.quaternion),
      );
  }
  expect(tick).toBe(60 * seconds);
  expect(new Set(effects).size).toBe(effects.length);
  return {
    maxViewKick,
    shots,
    reloads,
    reloadActions,
    launches,
    melee,
    effects,
    effectTimes,
    directions,
    origins,
    remote: replica.getEntities().get(id),
    result: replica.records<Trial>(RANGE_SCOPE).get(1),
    finishedAt,
    detonations,
  };
}

it.each(["falcon9", "cmp150", "dragon"] as const)(
  "carries the %s low on a toggled sprint, raises it to fire, and animates its full reload",
  async (weapon) => {
    const heights: number[] = [];
    const spreads: number[] = [];
    const axes: Vector3[] = [];
    const run = await replay(
      weapon,
      [
        [40, "KeyS", true],
        ...tap(45, "ShiftLeft"),
        ...tap(525, "KeyQ"),
        [650, "KeyS", false],
        ...tap(1205, "KeyR"),
        ...tap(1505, "KeyQ"),
      ],
      120,
      false,
      {
        startMs: 0,
        afterStep(tick, _range, _doc, pose) {
          heights[tick] = pose.position.y;
          spreads[tick] = pose.spread;
          axes[tick] = new Vector3(0, 0, -1).applyQuaternion(pose.rotation);
        },
      },
    );
    const running = heights.slice(15, 32);
    expect(Math.max(...running)).toBeLessThan(heights[2] - 0.025);
    expect(Math.max(...running) - Math.min(...running)).toBeGreaterThan(0.015);
    expect(axes[31].x).toBeLessThan(-0.3);
    expect(axes[31].y).toBeLessThan(-0.1);
    expect(axes[32].x).toBeCloseTo(0, 1);
    expect(run.shots).toEqual([32]);
    // Backpedalling lifts the barrel. The bullet can leave anywhere in the ring.
    expect(axes[32].y).toBeGreaterThan(weapon === "falcon9" ? 0.02 : 0.05);
    const sprintCone = WEAPONS[weapon].restSpread + 0.04;
    expect(spreads[31]).toBeCloseTo(sprintCone, 3);
    expect(spreads[32]).toBeGreaterThan(sprintCone);
    const error = Math.tan(run.directions[0].angleTo(axes[32]));
    expect(error).toBeGreaterThan(0);
    expect(error).toBeLessThanOrEqual(sprintCone);
    expect(spreads[73]).toBe(WEAPONS[weapon].restSpread);

    const start = 73;
    const duration = Math.round(60 * WEAPONS[weapon].reloadSeconds);
    const at = (fraction: number) => start + Math.round(duration * fraction);
    expect(run.reloads).toEqual([at(1)]);
    expect(run.reloadActions).toEqual([start + Math.ceil(duration * 0.58)]);
    expect(heights[start]).toBeCloseTo(heights[start - 1]);
    expect(heights[at(0.1)]).toBeLessThan(heights[start]);
    expect(heights[at(0.3)]).toBeLessThan(heights[at(0.1)]);
    expect(axes[at(0.3)].x).toBeLessThan(-0.12);
    const pull = at(weapon === "dragon" ? 0.25 : 0.29);
    expect(heights[at(0.38)] - heights[pull]).toBeGreaterThan(0.01);
    expect(heights[at(0.58)] - heights[at(0.67)]).toBeGreaterThan(0.01);
    expect(heights[at(0.9)]).toBeGreaterThan(heights[at(0.75)]);
    // Compare to the initial hold, before the sprint widened the FOV.
    expect(heights[at(1)]).toBeCloseTo(heights[2], 3);
    expect(axes[at(1)].distanceTo(axes[start])).toBeLessThan(0.001);
  },
);

it.each(
  rates.flatMap((fps) => [false, true].map((stalls) => ({ fps, stalls }))),
)(
  "keeps the CMP150 burst and reload on the same ticks at $fps FPS with stalls $stalls",
  async ({ fps, stalls }) => {
    const result = await replay("cmp150", burst, fps, stalls);
    expect(result.effects).toHaveLength(14);
    expect(result.shots).toEqual([
      2, 7, 11, 16, 20, 25, 29, 34, 38, 43, 47, 52, 56, 61,
    ]);
    expect(result.reloads).toEqual([151]);
    expect(result.reloadActions).toEqual([64 + Math.ceil(87 * 0.58)]);
    result.effectTimes.forEach((time, i) => {
      // The external clock is sampled to whole milliseconds.
      expect(
        Math.abs(time * 1000 - epochMs - (result.shots[i] * 1000) / 60),
      ).toBeLessThan(1);
    });
    expect(result.remote?.gameData).toMatchObject({ ammo: 32 });
    expect(result.remote?.gameData).not.toHaveProperty("reserve");
  },
);

async function recordAim(
  weapon: WeaponId,
  keys: Key[],
  { fps = 144, stalls = false, armStrength = 1, yaw = 0 } = {},
) {
  const directions: Vector3[] = [];
  await replay(weapon, keys, fps, stalls, {
    startMs: 0,
    armStrength,
    yaw,
    afterStep(tick, _range, _doc, pose) {
      directions[tick] = pose.direction.clone();
    },
  });
  return directions;
}

it("fires inside the pre-kick ring, widens follow-up shots, then regains precision", async () => {
  const spread: number[] = [];
  const launch = vi.spyOn(GunPose.prototype, "shotDirection");
  onTestFinished(() => launch.mockRestore());
  const run = await replay(
    "dragon",
    [[200, "KeyQ", true], [440, "KeyQ", false], ...tap(1100, "KeyQ")],
    120,
    false,
    {
      startMs: 0,
      afterStep(tick, _range, _doc, pose) {
        spread[tick] = pose.spread;
      },
    },
  );
  expect(run.shots).toHaveLength(4);
  const [first, second, third, rested] = run.shots;
  const cones = launch.mock.calls.map(([radius]) => radius);
  const rest = WEAPONS.dragon.restSpread;
  expect(cones[0]).toBe(rest);
  expect(spread[first]).toBeGreaterThan(rest);
  expect(spread[first + 1]).toBeLessThan(spread[first]);
  expect(cones[1]).toBeGreaterThan(rest);
  expect(cones[1]).toBeLessThan(spread[first]);
  expect(cones[2]).toBeGreaterThan(cones[1]);
  expect(spread[third]).toBeGreaterThan(spread[second]);
  expect(spread[rested - 1]).toBe(rest);
  expect(cones[3]).toBe(rest);
});

it("varies moving and settled shots inside the aim ring independently of display timing", async () => {
  const route: Key[] = [
    [40, "KeyD", true],
    [220, "KeyQ", true],
    [820, "KeyQ", false],
    [890, "KeyD", false],
    ...tap(1550, "KeyQ"),
  ];
  // Use the barrel at launch. The displayed pose can already have moved
  // by the time a catch-up frame presents the shot.
  const sample = GunPose.prototype.shotDirection;
  const offsets: Vector3[] = [];
  const spy = vi
    .spyOn(GunPose.prototype, "shotDirection")
    .mockImplementation(function (this: GunPose, spread) {
      const ray = sample.call(this, spread);
      const local = ray.clone().applyQuaternion(this.rotation.clone().invert());
      expect(Math.hypot(local.x, local.y) / -local.z).toBeLessThanOrEqual(
        spread + 1e-6,
      );
      offsets.push(local);
      return ray;
    });
  onTestFinished(() => spy.mockRestore());
  const run = await replay("dragon", route, 120, false, { startMs: 0 });
  const regular = offsets.splice(0);
  expect(regular).toHaveLength(run.shots.length);
  const settled = regular.at(-1)!;
  const error = Math.hypot(settled.x, settled.y) / -settled.z;
  expect(error).toBeGreaterThan(0);
  expect(error).toBeLessThanOrEqual(WEAPONS.dragon.restSpread);
  expect(new Set(regular.map((v) => v.x.toFixed(5))).size).toBeGreaterThan(3);
  await replay("dragon", route, 30, true, { startMs: 0 });
  expect(offsets).toHaveLength(regular.length);
  for (const [i, v] of offsets.entries())
    expect(v.distanceTo(regular[i])).toBeLessThan(1e-6);
});

it("keeps diagonal movement relative to the shooter's heading", async () => {
  const diagonal: Key[] = [
    [40, "KeyD", true],
    [40, "KeyW", true],
    [540, "KeyD", false],
    [540, "KeyW", false],
  ];
  const straight = await recordAim("dragon", diagonal);
  const yaw = Math.PI / 2;
  const turned = await recordAim("dragon", diagonal, { yaw });
  const local = turned[30].applyAxisAngle(new Vector3(0, 1, 0), -yaw);
  expect(local.x).toBeLessThan(-0.01);
  expect(local.y).toBeLessThan(-0.005);
  expect(local.distanceTo(straight[30])).toBeLessThan(1e-5);
});

it("increases both the deflection and the time to steady as speed rises", async () => {
  async function strafe(...modifier: Key[]) {
    const aim = await recordAim("dragon", [
      [40, "KeyD", true],
      ...modifier,
      [540, "KeyD", false],
    ]);
    const offset = -aim[33].x;
    // Count ticks after the last moving step until 95% of the offset is gone.
    const recovery = aim
      .slice(33)
      .findIndex((ray) => Math.abs(ray.x) < offset * 0.05);
    return { offset, recovery };
  }
  const crouch = await strafe([40, "KeyC", true]);
  const walk = await strafe();
  const sprint = await strafe(...tap(45, "ShiftLeft"));
  // Higher speeds cost more even after accounting for distance travelled.
  expect(walk.offset).toBeGreaterThan(crouch.offset * 2);
  expect(sprint.offset).toBeGreaterThan(walk.offset * 1.6);
  expect(crouch.recovery).toBeGreaterThan(0);
  expect(walk.recovery).toBeGreaterThan(crouch.recovery);
  expect(sprint.recovery).toBeGreaterThan(walk.recovery);
});

it("trails each direction of travel and settles more slowly with a heavier gun", async () => {
  const route: Key[] = [
    [40, "KeyD", true],
    [540, "KeyD", false],
    [1040, "KeyA", true],
    [1540, "KeyA", false],
    [1540, "KeyW", true],
    [2040, "KeyW", false],
    [2040, "KeyS", true],
    [2540, "KeyS", false],
    [2540, "KeyC", true],
    [2540, "KeyD", true],
    [3040, "KeyD", false],
  ];
  const rifle = await recordAim("dragon", route);
  expect(await recordAim("dragon", route, { fps: 30, stalls: true })).toEqual(
    rifle,
  );
  // The initial teleport to the lane must not disturb aim.
  expect(rifle[2]).toEqual(new Vector3(0, 0, -1));
  // At walking speed the rifle trails by about 4.2° sideways and 2.4° vertically.
  expect(rifle[30].x).toBeCloseTo(-0.074, 2);
  expect(rifle[90].x).toBeCloseTo(0.072, 2);
  expect(rifle[120].y).toBeCloseTo(-0.041, 2);
  expect(rifle[150].y).toBeCloseTo(0.043, 2);
  // Crouch-walking right deflects less than walking right at full speed.
  expect(rifle[180].x).toBeGreaterThan(rifle[30].x * 0.7);
  expect(rifle[180].x).toBeLessThan(rifle[30].x * 0.3);
  expect(rifle[240].distanceTo(rifle[2])).toBeLessThan(
    Math.abs(rifle[180].x) * 1e-4,
  );

  const pistol = await recordAim("falcon9", route);
  const smg = await recordAim("cmp150", route);
  const strong = await recordAim("dragon", route, { armStrength: 1.5 });
  expect(rifle[30].x).toBeLessThan(smg[30].x);
  expect(smg[30].x).toBeLessThan(pistol[30].x);
  expect(strong[30].x).toBeGreaterThan(rifle[30].x);
  // Both still trail at 100 ms. The pistol steadies within 200 ms.
  expect(rifle[39].x / rifle[33].x).toBeGreaterThan(0.58);
  expect(pistol[39].x / pistol[33].x).toBeGreaterThan(0.12);
  expect(pistol[45].x / pistol[33].x).toBeLessThan(0.05);
});

it("replays the same rifle climb through stalls and lets a stronger player hold a tighter burst", async () => {
  const standard = await recordAim("dragon", burst);
  expect(await recordAim("dragon", burst, { fps: 30, stalls: true })).toEqual(
    standard,
  );
  const strong = await recordAim("dragon", burst, {
    fps: 60,
    armStrength: 1.5,
  });
  expect(standard[2]).toEqual(strong[2]);
  expect(standard[56].y).toBeGreaterThan(2 * standard[14].y);
  expect(strong[56].y).toBeLessThan(standard[56].y);
  expect(standard[180].y).toBeCloseTo(0, 5);
});

it.each(["mouse", "touch", "gamepad"])(
  "passes both stationary waves with a reload and replicates the result using %s",
  async (device) => {
    // After the eighth shot, an empty trigger starts the reload.
    const keys = [
      500, 1500, 2500, 3500, 4500, 5500, 6500, 7500, 8000, 9800, 10800,
    ].flatMap((time): Key[] => [
      [time, "KeyQ", true],
      [time + 65, "KeyQ", false],
    ]);
    const run = await replay("falcon9", keys, 60, false, {
      startMs: 0,
      followTargets: true,
      device,
    });
    expect(run.result).toMatchObject({
      status: "passed",
      score: 200,
      shots: 10,
      hits: 10,
      destroyed: 10,
    });
    expect(run.result?.elapsed).toBeGreaterThan(10.8);
    expect(run.result?.elapsed).toBeLessThan(11.1);
    expect(run.result?.bests[0]).toBe(run.result?.elapsed);
    expect(run.effects).toHaveLength(10);
  },
);
it("rejects a queued press from the countdown when a stall crosses the start", async () => {
  const result = await replay(
    "falcon9",
    [...tap(190, "KeyQ"), ...tap(320, "KeyQ")],
    60,
    true,
    { startMs: 300 },
  );
  expect(result.shots).toEqual([20]);
  expect(result.effects).toHaveLength(1);
});

it("starts an automatic burst at the first eligible tick after the countdown", async () => {
  const result = await replay(
    "dragon",
    [
      [190, "KeyQ", true],
      [580, "KeyQ", false],
    ],
    60,
    true,
    { startMs: 295 },
  );
  expect(result.shots).toEqual([18, 24, 30]);
  expect(result.effects).toHaveLength(3);
});

it.each(rates)(
  "credits a bullet arriving just before tick 60 across a stall at %i FPS",
  async (fps) => {
    // The owner has one second left on a lane trial. The display stalls
    // between 890 and 1120 ms. The projectile crosses the face between
    // ticks 59 and 60, before expiry is processed at tick 60.
    const run = await replay("falcon9", tap(921, "KeyQ"), fps, true, {
      startMs: (1 - RANGE_MODES[0].seconds) * 1000,
      afterStep(tick, range) {
        if (tick === 59)
          expect(range.mine).toMatchObject({ shots: 1, hits: 0, score: 0 });
      },
    });
    expect(run.shots).toEqual([56]);
    expect(run.finishedAt).toBe(60);
    expect(run.result).toMatchObject({
      owner: 1,
      status: "failed",
      shots: 1,
      hits: 1,
      score: 20,
    });
    expect(accuracy(run.result!)).toBe(100);
  },
);

it.each(rates)(
  "counts a tick 59 launch but excludes its late impact at %i FPS",
  async (fps) => {
    const run = await replay("falcon9", tap(975, "KeyQ"), fps, true, {
      startMs: (1 - RANGE_MODES[0].seconds) * 1000,
    });
    expect(run.shots).toEqual([59]);
    expect(run.finishedAt).toBe(60);
    expect(run.result).toMatchObject({
      shots: 1,
      hits: 0,
      score: 0,
      status: "failed",
    });
  },
);

it.each(rates)(
  "restores a live trial for spectators and resets on restart at %i FPS",
  async (fps) => {
    const late = new Y.Doc();
    onTestFinished(() => late.destroy());
    const spectator = new RangeSession();
    spectator.attach(new SharedWorld(late), 2, "Guest");
    spectator.setConnected([1, 2]);
    const run = await replay("falcon9", tap(907, "KeyQ"), fps, true, {
      startMs: (1 - RANGE_MODES[0].seconds) * 1000,
      afterStep(tick, range, doc) {
        if (tick === 59) {
          Y.applyUpdate(late, Y.encodeStateAsUpdate(doc));
          const eye = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 2);
          spectator.update(range.stepTime, eye, undefined);
          spectator.shoot(
            eye,
            new Vector3(0, 0, -1),
            100,
            range.stepTime,
            "falcon9",
          );
          expect(spectator.lane).toMatchObject({
            owner: 1,
            score: 20,
            shots: 1,
          });
          expect(spectator.mine).toBeUndefined();
        }
        if (tick === 60) range.start("falcon9", 1);
      },
    });
    expect(run.finishedAt).toBe(60);
    expect(run.result).toMatchObject({
      mode: 1,
      status: "active",
      score: 0,
      shots: 0,
      hits: 0,
    });
    expect(run.remote?.gameData?.ammo).toBe(WEAPONS.falcon9.magazine);
  },
);

it.each(rates)("excludes the shot exactly at expiry at %i FPS", async (fps) => {
  const run = await replay("falcon9", tap(990, "KeyQ"), fps, true, {
    startMs: (1 - RANGE_MODES[0].seconds) * 1000,
  });
  expect(run.shots).toEqual([60]);
  expect(run.finishedAt).toBe(60);
  expect(run.result).toMatchObject({
    status: "failed",
    shots: 0,
    hits: 0,
    score: 0,
  });
});

it.each(rates)(
  "detects a moving target passing through the mine radius between renders at %i FPS",
  async (fps) => {
    const run = await replay(
      "dragon",
      [...tap(18, "KeyB"), ...tap(21, "KeyQ")],
      fps,
      true,
      {
        startMs: -309,
        mode: 1,
        minePosition: new Vector3(
          RANGE_MODES[1].targets[1].x - 2.15,
          1.8,
          RANGE_MODES[1].targets[1].z + Math.sqrt(8) - 0.001,
        ),
      },
    );
    expect(run.launches).toEqual([2]);
    expect(run.detonations).toEqual([57]);
    expect(run.effects).toHaveLength(1);
    expect(run.result).toMatchObject({
      status: "active",
      shots: 1,
      hits: 1,
      destroyed: 1,
      score: 10,
      pendingMines: [],
    });
    expect(run.remote?.gameData).toEqual({ ammo: 0 });
  },
);

it.each(rates)(
  "keeps Raven taps, cooldown, reload and repick ordered through stalls at %i FPS",
  async (fps) => {
    const result = await replay(
      "falcon9",
      [
        [18, "KeyQ", true],
        [140, "KeyQ", false],
        ...tap(158, "KeyQ"),
        ...tap(250, "KeyQ"),
        ...tap(400, "KeyQ"),
        ...tap(460, "KeyR"),
        ...tap(510, "KeyQ"),
        ...tap(520, "KeyR"),
        ...tap(1651, "KeyQ"),
        ...tap(1901, "KeyE"),
        ...tap(2101, "KeyE"),
      ],
      fps,
      true,
    );
    expect(result.shots).toEqual([2, 10, 24, 100]);
    expect(result.reloads).toEqual([97]);
    expect(result.effects).toHaveLength(4);
    expect(result.remote).toMatchObject({
      held: true,
      ownerVersion: 2,
      gameData: { ammo: 7 },
    });
  },
);

it.each(rates)(
  "applies the Raven melee cooldown for 36 ticks without spending ammunition at %i FPS",
  async (fps) => {
    const result = await replay(
      "falcon9",
      [
        ...tap(18, "KeyB"),
        ...tap(21, "KeyQ"),
        ...tap(616, "KeyQ"),
        ...tap(628, "KeyQ"),
        ...tap(1100, "KeyB"),
        ...tap(1260, "KeyQ"),
      ],
      fps,
      true,
    );
    expect(result.melee).toEqual([2, 38]);
    expect(result.shots).toEqual([76]);
    expect(result.remote?.gameData).toMatchObject({
      ammo: 7,
      secondary: false,
    });
  },
);

it.each(rates)(
  "launches one Dragon mine on the selected tick at %i FPS",
  async (fps) => {
    const result = await replay(
      "dragon",
      [
        ...tap(18, "KeyQ"),
        ...tap(190, "KeyB"),
        ...tap(192, "KeyQ"),
        ...tap(225, "KeyQ"),
      ],
      fps,
      true,
    );
    expect(result.shots).toEqual([2]);
    expect(result.launches).toEqual([12]);
    expect(result.effects).toHaveLength(1);
    expect(result.remote).toMatchObject({
      held: false,
      ownerVersion: 1,
      gameData: {
        ammo: 0,
        mine: true,
        mineId: expect.any(String),
        armedAt: expect.any(Number),
        expires: expect.any(Number),
      },
    });
    const data = result.remote!.gameData!;
    expect(Number(data.armedAt)).toBeGreaterThan(1_800_000_000);
    expect(Number(data.expires) - Number(data.armedAt)).toBeCloseTo(7.2, 5);
  },
);

it.each(rates)(
  "replicates the B-36 cycle and individual top-offs through stalls at %i FPS",
  async (fps) => {
    const result = await replay(
      "b36",
      [
        [18, "KeyQ", true],
        [960, "KeyQ", false],
        ...tap(1020, "KeyQ"),
        ...tap(1170, "KeyR"),
      ],
      fps,
      true,
    );
    expect(result.shots).toEqual([2, 62]);
    expect(result.effects).toHaveLength(2);
    expect(result.reloads).toEqual([110, 134]);
    // First shot ejects and closes. The second ejects, takes two rounds and closes.
    expect(result.reloadActions).toEqual([32, 56, 92, 110, 134, 164]);
    expect(result.remote?.gameData).toMatchObject({
      ammo: 5,
      boltPhase: "ready",
    });
  },
);

it.each([1750, 2000])(
  "cancels a B-36 top-off dropped at %i ms without losing seated rounds",
  async (drop) => {
    const result = await replay(
      "b36",
      [
        ...tap(18, "KeyQ"),
        ...tap(1020, "KeyQ"),
        ...tap(1170, "KeyR"),
        ...tap(drop, "KeyE"),
        ...tap(2320, "KeyE"),
      ],
      60,
      true,
    );
    const seated = drop === 2000 ? 1 : 0;
    expect(result.shots).toEqual([2, 62]);
    expect(result.reloads).toHaveLength(seated);
    expect(result.remote?.gameData).toMatchObject({
      ammo: 3 + seated,
      boltPhase: "ready",
    });
  },
);

it("kicks only the local Kestrel view and respects both reduced-motion preferences without changing launches", async () => {
  const previous = gameConfig.reduceCameraMotion;
  const preference = { matches: false };
  vi.stubGlobal("matchMedia", (query: string) =>
    query === "(prefers-reduced-motion: reduce)"
      ? preference
      : { matches: false },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
    gameConfig.reduceCameraMotion = previous;
  });
  const keys = [...tap(305, "KeyQ"), ...tap(655, "KeyQ")];
  const run = (weapon: WeaponId) =>
    replay(weapon, keys, 60, false, { startMs: 0, device: "touch" });
  gameConfig.reduceCameraMotion = false;
  const normal = await run("kestrel");
  expect((normal.maxViewKick * 180) / Math.PI).toBeGreaterThan(1.3);
  expect((normal.maxViewKick * 180) / Math.PI).toBeLessThan(1.5);
  expect((await run("falcon9")).maxViewKick).toBe(0);
  for (const inGame of [true, false]) {
    gameConfig.reduceCameraMotion = inGame;
    preference.matches = !inGame;
    const reduced = await run("kestrel");
    expect(reduced.maxViewKick).toBe(0);
    expect(reduced.shots).toEqual([19, 40]);
    expect(reduced.directions).toEqual(normal.directions);
    expect(reduced.origins).toEqual(normal.origins);
  }
});

it("replicates the rising Kestrel bore through six fastest presses, including catch-up frames", async () => {
  const def = WEAPONS.kestrel;
  const keys = Array.from({ length: 6 }, (_, i) =>
    tap(305 + i * 350, "KeyQ"),
  ).flat();
  async function run(fps: number, stalls: boolean, armStrength = 1) {
    const axes: Vector3[] = [],
      muzzles: Vector3[] = [],
      rings: Vector3[] = [];
    const result = await replay("kestrel", keys, fps, stalls, {
      startMs: 0,
      armStrength,
      afterStep(tick, _range, _owner, pose) {
        axes[tick] = new Vector3(0, 0, -1).applyQuaternion(pose.rotation);
        muzzles[tick] = new Vector3(0, def.boreY, def.muzzleZ)
          .applyQuaternion(pose.rotation)
          .add(pose.position);
        rings[tick] = pose.direction.clone();
      },
    });
    expect(result.shots).toEqual([19, 40, 61, 82, 103, 124]);
    expect(result.result?.shots).toBe(6);
    expect(result.directions).toHaveLength(6);
    for (const [i, tick] of result.shots.entries()) {
      expect(result.origins[i].distanceTo(muzzles[tick])).toBeLessThan(1e-5);
      expect(result.directions[i].angleTo(axes[tick])).toBeLessThan(0.003);
    }
    expect(rings[40].y - rings[19].y).toBeGreaterThan(0.02);
    expect(rings[230].y).toBeCloseTo(rings[19].y, 4);
    return result.directions;
  }
  const regular = await run(144, false);
  const stalled = await run(30, true);
  for (const [i, v] of regular.entries())
    expect(stalled[i].distanceTo(v)).toBeLessThan(1e-6);
  const stronger = await run(60, false, 1.5);
  expect(regular[5].y - regular[0].y).toBeGreaterThan(0.075);
  expect(regular[5].y - regular[0].y).toBeLessThan(0.12);
  expect(stronger[5].y).toBeLessThan(regular[5].y - 0.025);
});

it("can clear both stationary waves with paced Kestrel shots and one speedloader", async () => {
  const keys = [
    500, 1500, 2500, 3500, 4500, 5500, 5700, 9500, 10500, 11500, 12500,
  ].flatMap((ms) => tap(ms, "KeyQ"));
  const run = await replay("kestrel", keys, 60, false, {
    startMs: 0,
    followTargets: true,
  });
  expect(run.result).toMatchObject({
    status: "passed",
    shots: 10,
    hits: 10,
    destroyed: 10,
  });
});

it.each(rates)(
  "replicates Kestrel indexing, extraction and a cancelled top-off at %i FPS",
  async (fps) => {
    const run = await replay(
      "kestrel",
      [
        ...tap(18, "KeyQ"),
        ...tap(160, "KeyQ"),
        ...tap(380, "KeyQ"),
        ...tap(730, "KeyQ"),
        ...tap(820, "KeyR"),
        ...tap(2100, "KeyQ"),
        ...tap(3300, "KeyQ"),
      ],
      fps,
      true,
    );
    expect(run.shots).toEqual([2, 23, 44, 198]);
    expect(run.reloads).toEqual([138]);
    expect(run.reloadActions).toEqual([80, 102, 138, 165]);
    expect(run.remote?.gameData).toMatchObject({
      ammo: 3,
      spent: 1,
      chamber: 4,
      swingPhase: "ready",
      secondary: false,
    });
  },
);
it.each([
  [870, 4, 2],
  [1460, 4, 0],
  [2050, 5, 0],
])(
  "resumes the Kestrel on transfer at %i ms with only seated cartridges",
  async (drop, ammo, spent) => {
    const run = await replay(
      "kestrel",
      [
        ...tap(18, "KeyQ"),
        ...tap(380, "KeyQ"),
        ...tap(530, "KeyR"),
        ...tap(drop, "KeyE"),
        ...tap(2130, "KeyE"),
      ],
      60,
      true,
    );
    expect(run.remote).toMatchObject({
      held: true,
      gameData: { ammo, spent, chamber: 2, swingPhase: "ready" },
    });
  },
);

it.each(rates)(
  "replicates the six-case eject, speedloader transfer and latch on their exact ticks at %i FPS",
  async (fps) => {
    const run = await replay(
      "kestrel",
      [
        ...Array.from({ length: 6 }, (_, i) =>
          tap(18 + 355 * i, "KeyQ"),
        ).flat(),
        ...tap(1850, "KeyR"),
        ...tap(5700, "KeyQ"),
      ],
      fps,
      true,
      { startMs: 0, floor: true },
    );
    // Reload starts at tick 111. The loader seats all six at once.
    expect(run.reloadActions).toEqual([
      141, 163, 223, 264, 282, 286, 291, 297, 305, 315,
    ]);
    expect(run.reloads).toEqual([223]);
    expect(run.shots.at(-1)).toBe(342);
    expect(run.remote?.gameData).toMatchObject({
      ammo: 5,
      spent: 1,
      chamber: 1,
      swingPhase: "ready",
    });
  },
);

it.each([
  [3680, 0],
  [3760, 6],
])(
  "transfers all or none of the speedloader on a drop at %i ms",
  async (drop, ammo) => {
    const run = await replay(
      "kestrel",
      [
        ...Array.from({ length: 6 }, (_, i) =>
          tap(18 + 355 * i, "KeyQ"),
        ).flat(),
        ...tap(1850, "KeyR"),
        ...tap(drop, "KeyE"),
        ...tap(3880, "KeyE"),
      ],
      60,
      true,
    );
    expect(run.shots).toHaveLength(6);
    expect(run.remote).toMatchObject({
      held: true,
      gameData: { ammo, spent: 0, chamber: 0, swingPhase: "ready" },
    });
  },
);

it("carries the Kestrel through a walk, sprint, crouch, jump and aimed shot", async () => {
  const height: number[] = [],
    side: number[] = [];
  const run = await replay(
    "kestrel",
    [
      [350, "KeyW", true],
      [730, "ShiftLeft", true],
      [1210, "ShiftLeft", false],
      [1210, "KeyW", false],
      [1440, "KeyC", true],
      [1910, "KeyC", false],
      [2240, "Space", true],
      [2790, "Space", false],
      [3300, "KeyF", true],
      ...tap(3600, "KeyQ"),
      [3790, "KeyF", false],
    ],
    60,
    false,
    {
      startMs: 0,
      floor: true,
      afterStep(tick, _range, _doc, pose) {
        height[tick] = pose.position.y;
        side[tick] = new Vector3(0, 0, -1).applyQuaternion(pose.rotation).x;
      },
    },
  );
  expect(side[35]).toBeGreaterThan(-0.1);
  expect(side[65]).toBeLessThan(-0.3);
  expect(height[110]).toBeLessThan(height[35] - 0.4);
  expect(height[161]).toBeGreaterThan(height[35] + 0.7);
  expect(height[210]).toBeCloseTo(height[35], 1);
  expect(run.shots).toEqual([216]);
  expect(run.remote?.gameData).toMatchObject({ ammo: 5, chamber: 1, spent: 1 });
});
