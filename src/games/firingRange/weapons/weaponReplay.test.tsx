// @vitest-environment happy-dom
import { RANGE, TARGETS } from "@/constants/range";
import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BallCollider,
  RigidBody,
  useAfterPhysicsStep,
} from "@react-three/rapier";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { Vector3 } from "three";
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
  RUN_SECONDS,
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
import { EquipmentSync } from "@/gameplay/equipment/EquipmentSync";
import type { HeldPose } from "@/gameplay/equipment/HeldPose";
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
const rates = [30, 60, 120, 144, 240];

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
    lane?: number;
    minePosition?: Vector3;
    secondTarget?: number;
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
        const bay = new Vector3(
          TARGETS[trial.lane ?? 0].x,
          0.97,
          RANGE.firingLine + 2,
        );
        physics.forEachRigidBody((body) => {
          if (!body.isDynamic()) return;
          body.setTranslation(bay, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setGravityScale(0, true);
        });
        range.start(
          weapon,
          trial.lane ?? 0,
          (epochMs + trial.startMs) / 1000 - COUNTDOWN,
          bay,
        );
      }
      if (trial && range.mine?.status !== "active") finishedAt ??= tick;
      trial?.afterStep?.(tick, range, owner, heldPose.current);
      if (trial?.secondTarget !== undefined && range.mine?.destroyed === 1)
        camera.lookAt(range.target(trial.secondTarget, range.stepTime).point);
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
  const wall = vi
    .spyOn(Date, "now")
    .mockImplementation(() => epochMs + Math.round(ms));
  onTestFinished(() => {
    origin.mockRestore();
    clock.mockRestore();
    wall.mockRestore();
  });
  if (device === "gamepad") pressed.add(2);
  advance(0);
  for (let frame = 1; frame <= fps * 4; frame++) {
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
  }
  expect(tick).toBe(240);
  expect(new Set(effects).size).toBe(effects.length);
  return {
    shots,
    reloads,
    reloadActions,
    launches,
    melee,
    effects,
    effectTimes,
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
    // Sprinting backwards lifts the pistol shot above the bull's centre
    // and carries the two heavier weapons over the top of the target.
    if (weapon === "falcon9") {
      expect(run.result?.hits).toBe(1);
      expect(run.result?.impacts?.[0]?.y).toBeGreaterThan(0.32);
    } else {
      expect(axes[32].y).toBeGreaterThan(0.05);
      expect(run.result?.hits).toBe(0);
    }

    const start = 73;
    const duration = Math.round(60 * WEAPONS[weapon].reloadSeconds);
    const at = (fraction: number) => start + Math.round(duration * fraction);
    expect(run.reloads).toEqual([at(1)]);
    expect(run.reloadActions).toEqual([start + Math.ceil(duration * 0.58)]);
    expect(heights[start]).toBeCloseTo(heights[start - 1]);
    expect(heights[at(0.1)]).toBeLessThan(heights[start]);
    expect(heights[at(0.3)]).toBeLessThan(heights[at(0.1)]);
    expect(axes[at(0.3)].x).toBeLessThan(-0.12);
    expect(heights[at(0.38)] - heights[at(0.29)]).toBeGreaterThan(0.01);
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
    expect(result.remote?.gameData).toMatchObject({ ammo: 32, reserve: 242 });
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
  // At walking speed the rifle trails by about 5° sideways and 2.8° vertically.
  expect(rifle[30].x).toBeCloseTo(-0.087, 2);
  expect(rifle[90].x).toBeCloseTo(0.085, 2);
  expect(rifle[120].y).toBeCloseTo(-0.048, 2);
  expect(rifle[150].y).toBeCloseTo(0.05, 2);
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
  "passes a lane trial replicated to a peer using %s",
  async (device) => {
    const keys = [110, 380, 2600, 2870].flatMap((time): Key[] => [
      [time, "KeyQ", true],
      [time + 65, "KeyQ", false],
    ]);
    const run = await replay("falcon9", keys, 60, false, {
      startMs: 0,
      secondTarget: 3,
      device,
    });
    expect(run.result).toMatchObject({
      status: "passed",
      score: 80,
      shots: 4,
      hits: 4,
      destroyed: 2,
    });
    expect(run.result?.elapsed).toBeGreaterThan(2.87);
    expect(run.result?.elapsed).toBeLessThan(3.1);
    expect(run.result?.bests[0]).toBe(run.result?.elapsed);
    expect(run.effects).toHaveLength(4);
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
      startMs: (1 - RUN_SECONDS) * 1000,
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
      startMs: (1 - RUN_SECONDS) * 1000,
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
      startMs: (1 - RUN_SECONDS) * 1000,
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
          expect(spectator.lanes[0]).toMatchObject({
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
      lane: 1,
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
    startMs: (1 - RUN_SECONDS) * 1000,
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
        lane: 1,
        minePosition: new Vector3(
          TARGETS[1].x - 1.8,
          1.8,
          TARGETS[1].z + Math.sqrt(8) - 0.001,
        ),
      },
    );
    expect(run.launches).toEqual([2]);
    expect(run.detonations).toEqual([56]);
    expect(run.effects).toHaveLength(1);
    expect(run.result).toMatchObject({
      status: "active",
      shots: 1,
      hits: 1,
      destroyed: 1,
      score: 10,
      pendingMines: [],
    });
    expect(run.remote?.gameData).toEqual({ ammo: 0, reserve: 240 });
  },
);

it.each(rates)(
  "keeps Falcon taps, cooldown, reload and repick ordered through stalls at %i FPS",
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
      gameData: { ammo: 7, reserve: 77 },
    });
  },
);

it.each(rates)(
  "applies the Falcon melee cooldown for 36 ticks without spending ammunition at %i FPS",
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
      reserve: 80,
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
        reserve: 240,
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
