import { budgetMs, targetFps } from "@/utils/frameTiming";
import { MathUtils, Vector3, type Camera } from "three";
import { DAY_MS } from "@/world/environment/sky/Daylight";
import { COURT, HOOPS } from "@/constants/basketball";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import {
  BARREL_RAMP,
  BLAST_BAY,
  DROP_SLOTS,
  LAB,
  PEGS,
  POOL,
} from "@/constants/lab";
import { impactPanels, LANES, RANGE, TARGETS } from "@/constants/range";
import { materialBurst, materialView } from "./materials";
import { timber, timberView } from "./timber";

export { budgetMs, longFrameMs } from "@/utils/frameTiming";
export const startTime = DAY_MS * 0.18;
export const benchmarkHeight = 1440;
export const defaultFrames = 240;
export const warmupFrames = 24;

// At a 20° sight angle, these charge times put the ball through the rim
// from the indicated distances. Aim wide on the first attempt.
export const courtShots = [
  { start: 0, distance: 5.72, chargeTicks: 50, offset: 0.53 },
  { start: 3.5, distance: 5.72, chargeTicks: 50, offset: 0 },
  { start: 7.5, distance: 7.67, chargeTicks: 67, offset: 0 },
];
export const chargeStartTick = 40;

// Seconds of gameplay at each station. A short sample must still cover
// the last collision, even when rendering faster than real time.
const duration = {
  atrium: 2,
  court: 13,
  windows: 2,
  range: 9,
  load: 4.5,
  flotation: 3,
  timber: timber.seconds,
  impact: 3.5,
  articulation: 3,
  pachinko: 12,
  blast: 4,
  concrete: materialBurst.seconds,
  glass: materialBurst.seconds,
  obsidian: materialBurst.seconds,
  wood: materialBurst.seconds,
};
export type Segment = keyof typeof duration;
export const scenes = Object.keys(duration) as Segment[];
export const labels: Record<Segment, string> = {
  atrium: "Atrium",
  court: "Basketball",
  windows: "Windows",
  range: "Target practice",
  load: "Load collapse",
  flotation: "Pool throw",
  timber: "Wood destruction",
  impact: "Pendulum",
  articulation: "Standing dummy",
  pachinko: "Pachinko",
  blast: "Explosive barrels",
  concrete: "Concrete impacts",
  glass: "Glass impacts",
  obsidian: "Obsidian impacts",
  wood: "Wood impacts",
};

export function* route(
  count = defaultFrames,
  views: readonly Segment[] = scenes,
) {
  if (!Number.isSafeInteger(count) || count <= 0)
    throw Error("Frames per shot must be a positive integer");
  let tick = 0;
  for (const warmup of [true, false]) {
    for (const shot of views) {
      const frames = warmup
        ? warmupFrames
        : Math.max(count, duration[shot] * targetFps);
      for (let i = 0; i < frames; i++) {
        yield {
          shot,
          warmup,
          last: i === frames - 1,
          progress: i / frames,
          time: warmup ? (i / frames) * duration[shot] : i / targetFps,
          // Keep exact 60 Hz boundaries just inside the next Rapier step
          // even when the second pass adds a large elapsed-time offset.
          seconds: ++tick / targetFps + 1e-9,
          skyTime: startTime + tick * budgetMs,
        };
      }
    }
  }
}
export type RouteFrame =
  ReturnType<typeof route> extends Generator<infer F> ? F : never;

const eye = 1.83;
const { rim } = HOOPS[1];
const aimSlope = Math.tan(MathUtils.degToRad(20));
const stopX = PEGS.wall + BARREL_RAMP.depth / 2;
const focus = new Vector3(),
  followPoint = new Vector3();

// First-person marks, with cuts between stations. Keep the sight still for
// the handled barrel to settle, then follow the moving load or rebound.
export function setShot(
  camera: Camera,
  { shot, time: t, progress }: RouteFrame,
) {
  const pan = Math.sin(progress * Math.PI * 2);
  const ease = (start: number, end: number) =>
    MathUtils.smoothstep(t, start, end);
  const { x, z } = COURT;
  switch (shot) {
    case "atrium":
      camera.position.set(11 - 6 * progress, eye, -20 + 2 * pan);
      focus.set(-2, 2.6, -20 + 11 * pan);
      break;
    case "court": {
      const attempt = courtShots.findLastIndex((a) => t >= a.start);
      const { start, distance, chargeTicks, offset } = courtShots[attempt];
      const s = t - start;
      const move = MathUtils.smoothstep(s, 0, 0.65);
      const release = (chargeStartTick + chargeTicks) * PHYSICS_STEP;
      const follow = MathUtils.smoothstep(s, release + 0.15, release + 1.35);
      // Step back from the two-point mark and lift the sight for the longer throw.
      const stepBack = attempt === 2;
      const from = stepBack ? courtShots[1].distance : distance + 1.65;
      const aim = eye + distance * aimSlope;
      const fromY = stepBack ? eye + from * aimSlope - 1.75 : aim;
      camera.position.set(rim.x - MathUtils.lerp(from, distance, move), eye, z);
      focus.set(
        rim.x,
        MathUtils.lerp(fromY, aim, move) - 1.75 * follow,
        z + offset,
      );
      break;
    }
    case "windows":
      camera.position.set(x - 4 + 8 * progress, eye, z + 9);
      focus.set(x + 6 * pan, 4 + 2 * pan, z + 17);
      break;
    case "range": {
      const lane = Math.min(LANES.length - 1, Math.floor(t / 3));
      const near = TARGETS[lane],
        far = TARGETS[lane + LANES.length];
      const start = lane * 3;
      const move = lane === 0 ? 1 : ease(start - 0.05, start + 1.15);
      const aim = ease(start + 1.63, start + 2);
      camera.position.set(
        LANES[lane] - RANGE.laneWidth * (1 - move),
        eye,
        RANGE.firingLine + 3.15,
      );
      focus.copy(near).lerp(far, aim);
      // Exercise normal hits on the near white ring and bullseyes at distance.
      focus.y += 0.26 * (1 - aim);
      if (lane > 0)
        focus.lerp(
          TARGETS[lane + LANES.length - 1],
          1 - ease(start, start + 0.7),
        );
      break;
    }
    case "load":
      camera.position.set(-14.8 - ease(1, 3) * 1.6, eye, -19.05);
      focus.set(
        POOL.x + POOL.halfX + 0.44,
        0.71,
        -18.22 + 2.94 * ease(1.02, 1.47),
      );
      focus.lerp(followPoint.set(-20, 0.5, -16.75), ease(2, 2.7));
      break;
    case "flotation":
      camera.position.set(-34, eye, -19);
      focus
        .set(-32, 0.38, -19)
        .lerp(followPoint.set(-26, 0.2, -19), ease(0.3, 0.85));
      focus.y -= ease(1.2, 2);
      break;
    case "timber":
      camera.position.y = eye;
      timberView(t, camera.position, focus);
      break;
    case "impact":
      camera.position.set(-32 - ease(1, 3), eye, -25.35);
      focus.set(LAB.pivot[0] + 4, LAB.pivot[1] - 4, LAB.pivot[2]);
      focus.lerp(
        followPoint.set(LAB.pivot[0] - 1.5, 1, LAB.pivot[2]),
        ease(0.8, 2.3),
      );
      break;
    case "articulation":
      camera.position.set(-30.6, eye, -11 - ease(1, 3) * 1.5);
      focus.set(LAB.dummy[0], 2.17 - 1.65 * ease(0.85, 2.2), LAB.dummy[2]);
      break;
    case "pachinko":
      camera.position.set(-43 + 2 * ease(5, 9), eye, LAB.z);
      focus.set(stopX, BARREL_RAMP.height + 0.08, BARREL_RAMP.lip - 0.1);
      for (const [i, slot] of DROP_SLOTS.entries()) {
        const start = 1.2 + 0.7 * i;
        const [x, y, z] = slot.position;
        focus.lerp(followPoint.set(x, y + 2.17, z), ease(start, start + 0.24));
      }
      focus.lerp(followPoint.set(-60, 11, LAB.z - 3), ease(4.85, 6.4));
      focus.lerp(followPoint.set(-60, 1, LAB.z), ease(6.4, 10.25));
      break;
    case "blast":
      camera.position.set(BLAST_BAY.x + 7.5, eye, BLAST_BAY.z - 0.5);
      focus
        .set(...BLAST_BAY.single)
        .lerp(followPoint.set(...BLAST_BAY.pair), ease(1.15, 1.65));
      break;
    case "concrete":
    case "glass":
    case "obsidian":
    case "wood":
      materialView(
        impactPanels.find((panel) => panel.id === shot)!,
        t,
        camera.position,
        focus,
      );
      break;
  }
  camera.lookAt(focus);
}
