// @vitest-environment happy-dom
import { useFrame } from "@react-three/fiber";
import { useBeforePhysicsStep } from "@react-three/rapier";
import { it, expect, onTestFinished } from "vitest";
import { InputManager } from "@/engine/input/InputManager";
import { KeyboardMouseSource } from "@/engine/input/sources/KeyboardMouseSource";
import { createEmptyFrame, type ButtonAction } from "@/engine/input/actions";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { INPUT_PRIORITY } from "@/engine/physics/frameOrder";
import { InputTimeline } from "./InputTimeline";

it.each([
  { frames: [4, 9, 35], menu: false },
  { frames: [35], menu: false },
  { frames: [4, 9, 35], menu: true },
])(
  "routes a tap to the first eligible step at $frames ms with menu interruption $menu",
  async ({ frames, menu }) => {
    const mount = await createPhysicsScene();
    const device = new InputManager([new KeyboardMouseSource()]);
    onTestFinished(device.connect());
    const timeline = new InputTimeline(0);
    onTestFinished(device.observe(timeline));
    const ticks: boolean[][] = [];
    function Fixture() {
      useFrame(
        ({ clock }, dt) => device.update(dt, clock.elapsedTime * 1000),
        INPUT_PRIORITY,
      );
      useBeforePhysicsStep(() => {
        ticks.push(timeline.consume().transitions.map(({ down }) => down));
      });
      return null;
    }
    const { advance } = await mount(<Fixture />);
    const changes = [
      [2, true],
      [7, false],
    ] as const;
    let next = 0;
    for (const time of frames) {
      while (next < changes.length && changes[next][0] <= time) {
        const [stamp, down] = changes[next++];
        const event = new KeyboardEvent(down ? "keydown" : "keyup", {
          code: "KeyE",
        });
        Object.defineProperty(event, "timeStamp", { value: stamp });
        window.dispatchEvent(event);
      }
      // The menu opens at 10 ms, after the last sample but before any step.
      if (menu && time > 10) device.setGameplayActive(false);
      advance(time / 1000);
    }
    expect(ticks).toEqual(menu ? [[], []] : [[true, false], []]);
  },
);

// Replay observations at their original times. Only the render schedule and
// the number of observations delivered together vary between runs.
type Observation = {
  time: number;
  button?: [ButtonAction, boolean];
  moveY?: number;
  yaw?: number;
  pitch?: number;
  cancel?: boolean;
};
const route: Observation[] = [
  { time: 2, moveY: -1 },
  { time: 41, button: ["jump", true] },
  { time: 49, button: ["jump", false] },
  { time: 61, button: ["interact", true] },
  { time: 62, button: ["interact", false] },
  { time: 63, button: ["interact", true] },
  { time: 64, button: ["interact", false] },
  { time: 102, button: ["chargeThrow", true] },
  { time: 210, yaw: 0.09, pitch: -0.02 },
  { time: 501, moveY: 0 },
  { time: 601, yaw: 0.03, pitch: -0.02 },
  { time: 602, button: ["chargeThrow", false] },
  { time: 670, button: ["interact", true] },
  { time: 671, button: ["interact", false] },
  { time: 724, button: ["chargeThrow", true] },
  { time: 1002, button: ["chargeThrow", false] },
  { time: 1008, cancel: true },
];

async function replay(fps: number, stalls: boolean) {
  const mount = await createPhysicsScene();
  const timeline = new InputTimeline(0);
  const commands: ReturnType<InputTimeline["consume"]>[] = [];
  const sample = createEmptyFrame();
  let next = 0;
  function Fixture() {
    useFrame(({ clock }) => {
      while (
        next < route.length &&
        route[next].time <= clock.elapsedTime * 1000
      ) {
        const { time, button, moveY, yaw, pitch, cancel } = route[next++];
        if (cancel) {
          timeline.cancel();
          continue;
        }
        sample.moveY = moveY ?? sample.moveY;
        sample.lookYaw = yaw ?? 0;
        sample.lookPitch = pitch ?? 0;
        timeline.sample(
          time,
          sample,
          button ? [{ action: button[0], down: button[1], time }] : [],
        );
      }
    }, INPUT_PRIORITY);
    useBeforePhysicsStep(() => {
      commands.push(timeline.consume());
    });
    return null;
  }
  const { advance } = await mount(<Fixture />);
  for (let i = 1; i / fps < 1.1; i++) {
    const time = i / fps;
    if (
      stalls &&
      ((time >= 0.16 && time < 0.26) || (time >= 0.525 && time < 0.63))
    )
      continue;
    advance(time + 1e-6);
  }
  advance(1.1 + 1e-6);
  return commands;
}

it("replays identical commands on fresh clocks from 30 to 240 FPS with stalls", async () => {
  const reference = await replay(60, false);
  expect(reference).toHaveLength(66);
  const edges = reference.flatMap(({ tick, transitions }) =>
    transitions.map(({ action, down }) => [tick, action, down]),
  );
  expect(edges).toEqual([
    [3, "jump", true],
    [3, "jump", false],
    [4, "interact", true],
    [4, "interact", false],
    [4, "interact", true],
    [4, "interact", false],
    [7, "chargeThrow", true],
    [37, "chargeThrow", false],
    [41, "interact", true],
    [41, "interact", false],
    [44, "chargeThrow", true],
  ]);
  expect(reference.filter((c) => c.frame.moveY === -1)).toHaveLength(30);
  expect(reference.filter((c) => c.frame.buttons.chargeThrow)).toHaveLength(
    30 + 17,
  );
  expect(reference[36].frame).toMatchObject({
    lookYaw: 0.03,
    lookPitch: -0.02,
  });
  expect(reference.reduce((sum, c) => sum + c.frame.lookYaw, 0)).toBeCloseTo(
    0.12,
    12,
  );
  expect(reference.reduce((sum, c) => sum + c.frame.lookPitch, 0)).toBeCloseTo(
    -0.04,
    12,
  );
  expect(reference.filter((c) => c.cancelled).map((c) => c.tick)).toEqual([61]);
  const delays = reference.flatMap(({ deadlineMs, transitions }) =>
    transitions.map((t) => deadlineMs - t.time),
  );
  expect(Math.min(...delays)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...delays)).toBeCloseTo(14 + 2 / 3, 8);
  for (const fps of [30, 60, 120, 144, 240]) {
    for (const stalls of [false, true]) {
      expect(await replay(fps, stalls), `${fps} FPS, stalls=${stalls}`).toEqual(
        reference,
      );
    }
  }
});
it("merges a timed movement key with the stick position known at that instant", () => {
  let stickX = 0.5;
  const manager = new InputManager([
    new KeyboardMouseSource(),
    {
      id: "gamepad",
      connect: () => () => {},
      reset() {},
      sample(frame) {
        frame.moveX = stickX;
      },
    },
  ]);
  const timeline = new InputTimeline();
  onTestFinished(manager.connect());
  onTestFinished(manager.observe(timeline));
  manager.update(0, 1000);
  for (const [type, time] of [
    ["keydown", 1003],
    ["keyup", 1020],
  ] as const) {
    const event = new KeyboardEvent(type, { code: "KeyW" });
    Object.defineProperty(event, "timeStamp", { value: time });
    window.dispatchEvent(event);
  }
  stickX = -0.4;
  manager.update(0.035, 1035);
  const first = timeline.consume();
  expect(first.frame.moveX).toBeCloseTo(0.5 / Math.hypot(0.5, 1));
  expect(first.frame.moveY).toBeCloseTo(-1 / Math.hypot(0.5, 1));
  expect(timeline.consume().frame).toMatchObject({ moveX: 0.5, moveY: 0 });
  expect(timeline.consume().frame).toMatchObject({ moveX: -0.4, moveY: 0 });
});
