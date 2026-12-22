// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { basename, delimiter } from "node:path";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import {
  INPUT_PRIORITY,
  MAX_PHYSICS_DELTA,
  PHYSICS_PRIORITY,
  PHYSICS_STEP,
} from "@/engine/physics/frameOrder";
import { FrameTrace, summarizeTiming } from "@/gameplay/frameTrace";
import { metrics } from "@/gameplay/metrics";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { WALK_SPEED } from "@/gameplay/player/playerMovement";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { InputManager } from "@/engine/input/InputManager";
import { distribution } from "@/utils/frameTiming";

// The graphics benchmark scripts the camera. Here we drive the actual player
// on a flat floor with a constant input, isolating presentation from GPU cost.
const input = new InputManager([
  {
    id: "keyboard",
    connect: () => () => {},
    reset() {},
    sample(frame) {
      frame.moveY = -1;
    },
  },
]);
vi.mock("@/engine/input/useInput", () => ({ useInput: () => input }));

const cases = [
  { name: "120 Hz", ms: Array<number>(240).fill(1000 / 120), between: 120 },
  { name: "144 Hz", ms: Array<number>(288).fill(1000 / 144), between: 168 },
  {
    name: "uneven",
    ms: [
      ...Array.from({ length: 30 }, () => [
        7, 9, 6, 11, 8, 8, 34, 5, 12, 4,
      ]).flat(),
      170,
      7,
      9,
    ],
  },
];
for (const file of process.env.CAMERA_TRACES?.split(delimiter) ?? []) {
  const { frames } = JSON.parse(readFileSync(file, "utf8"));
  if (
    !Array.isArray(frames) ||
    !frames.length ||
    frames.some((f) => !Number.isFinite(f?.frameMs) || f.frameMs < 0)
  )
    throw Error(`Invalid timing capture: ${file}`);
  // Longer suspensions cancel input. Replay only the simulated time so
  // the straight-line reference still holds during a catch-up frame.
  cases.push({
    name: basename(file),
    ms: frames.map((f) => Math.min(f.frameMs, MAX_PHYSICS_DELTA * 1000)),
  });
}

test.each(cases)(
  "first-person camera travel · $name",
  async ({ name, ms, between }) => {
    let elapsed = PHYSICS_STEP + 0.003;
    const mount = await createPhysicsScene(elapsed);
    // Allow for the entire walk even on long, low-refresh captures.
    const floorDepth =
      10 + (WALK_SPEED * ms.reduce((sum, dt) => sum + dt, 0)) / 1000;
    const trace = new FrameTrace();
    metrics.trace = trace;
    onTestFinished(() => {
      metrics.trace = null;
    });
    let bodyZ = 0;

    function Scene({ active }: { active: boolean }) {
      const { completedEye } = useEquipment();
      useFrame((_, dt) => input.update(dt, elapsed * 1000), INPUT_PRIORITY);
      useFrame(({ camera }) => {
        trace.targetingEye.copy(camera.position);
      }, PHYSICS_PRIORITY - 0.001);
      useFrame(() => {
        bodyZ = completedEye.current?.z ?? 0;
      });
      return (
        <>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider
              args={[10, 0.1, floorDepth]}
              position={[0, -0.1, 0]}
            />
          </RigidBody>
          <FirstPersonPlayer
            spawn={{ position: [0, 1.01, 0], yaw: 0 }}
            active={active}
          />
        </>
      );
    }
    const scene = (active: boolean) => (
      <EquipmentProvider>
        <FiringRangeProvider>
          <Scene active={active} />
        </FiringRangeProvider>
      </EquipmentProvider>
    );
    const { camera, advance } = await mount(scene(false));
    expect(trace.frame.steps).toBe(0);
    function render(dt: number) {
      elapsed += dt;
      advance(elapsed, false);
    }
    for (let i = 0; i < 30; i++) render(1 / 120);
    await mount(scene(true));
    for (let i = 0; i < 30; i++) render(PHYSICS_STEP);

    // Ground friction slightly reduces the commanded walking speed. Measure settled
    // body speed independently of the camera and the measured intervals.
    const start = bodyZ;
    render(PHYSICS_STEP);
    const cmPerSecond = (100 * (start - bodyZ)) / PHYSICS_STEP;
    expect(cmPerSecond).toBeGreaterThan(100 * WALK_SPEED - 20);
    expect(cmPerSecond).toBeLessThan(100 * WALK_SPEED + 10);
    trace.finish(elapsed * 1000, 0, 0, camera);
    const errors: number[] = [];
    const cpu: number[] = [];
    const samples = [];
    for (const interval of ms) {
      const z = camera.position.z;
      trace.frame.frameMs = interval;
      const before = performance.now();
      render(interval / 1000);
      const after = performance.now();
      cpu.push(after - before);
      samples.push(trace.frame);
      trace.finish(elapsed * 1000, before, after, camera);
      const distance = 100 * (z - camera.position.z);
      const expected = (cmPerSecond * interval) / 1000;
      errors.push(Math.abs(distance - expected));
    }
    const travel = distribution(errors)!;
    const { frozenBetweenTicks, betweenTickFrames } = summarizeTiming(samples);
    // With no new physics step the eye used for targeting should match the
    // one rendered by Rapier, even after a catch-up frame or a menu.
    const targetingError = distribution(
      samples.filter((f) => !f.steps).map((f) => f.targetGapCm),
    );
    console.log(
      `${name} · ${ms.length} frames · ${frozenBetweenTicks}/${betweenTickFrames} frozen between ticks · travel error p95/max ${travel.p95.toFixed(4)}/${travel.max.toFixed(4)} cm · CPU p95 ${distribution(cpu)!.p95.toFixed(3)} ms`,
    );
    if (between !== undefined) expect(betweenTickFrames).toBe(between);
    expect(frozenBetweenTicks).toBe(0);
    expect(travel.max).toBeLessThan(0.02);
    if (targetingError) expect(targetingError.max).toBeLessThan(0.02);
  },
);
