import {
  BALL_RADIUS,
  CHALLENGE_BALL_IDS,
  COURT,
  HOOPS,
  RIM_RADIUS,
  RIM_Y,
  THREE_POINT_ARC_RADIUS,
  THREE_POINT_CORNER,
  type Hoop,
} from "@/constants/basketball";
import type { Module, Entity } from "@/engine/simulation/Simulation";

export const BASKET_CUE = "basket";
export const BACKBOARD_CUE = "backboard-hit";

export function shotCredit(
  id: number,
  shooter: number,
  version: number,
  round: string,
  [x, z]: [number, number],
  colorIndex: number,
) {
  // Carry both attribution and appearance through a mid-flight handoff.
  // The shooter can change color or leave before the shot reaches the rim.
  return {
    round,
    shotId: `${id}:${shooter}:${version}`,
    shooter,
    colorIndex,
    x,
    z,
  };
}

export function shotValue({ rim }: Hoop, x: number, z: number) {
  return Math.hypot(x - rim.x, z - rim.z) >= THREE_POINT_ARC_RADIUS ||
    Math.abs(z - rim.z) >= THREE_POINT_CORNER
    ? 3
    : 2;
}

function crossedHoop({ previous: a, position: b }: Entity) {
  if (!(a.y > RIM_Y && b.y <= RIM_Y)) return;
  const t = (a.y - RIM_Y) / (a.y - b.y);
  const x = a.x + t * (b.x - a.x);
  const z = a.z + t * (b.z - a.z);
  return HOOPS.find(
    ({ rim }) =>
      Math.hypot(x - rim.x, z - rim.z) < RIM_RADIUS - BALL_RADIUS + 0.08,
  );
}

export const basketballRules: Module = {
  kind: "basketball",
  step(e, room) {
    if (e.held || !e.dynamic) return;
    if (
      e.position.y < -0.8 ||
      (e.position.z < COURT.entryZ - 0.5 && !CHALLENGE_BALL_IDS.includes(e.id))
    ) {
      e.data = undefined;
      e.respawn = true;
      return;
    }
    const shot = e.data;
    if (
      !shot ||
      typeof shot.shotId !== "string" ||
      typeof shot.round !== "string" ||
      typeof shot.shooter !== "number" ||
      typeof shot.x !== "number" ||
      !Number.isFinite(shot.x) ||
      typeof shot.z !== "number" ||
      !Number.isFinite(shot.z)
    )
      return;
    const hoop = crossedHoop(e);
    if (!hoop) return;
    // A challenge make still drives the net, backboard and sound. Its
    // weighted points belong exclusively to the shooter's personal run.
    const contest = shot.challengeEnd !== undefined;
    const points = shotValue(hoop, shot.x, shot.z);
    if (
      contest
        ? shot.challengeEnd === hoop.end
        : room.award(shot.round, shot.shotId, shot.shooter, points)
    ) {
      room.emit(BASKET_CUE, {
        id: shot.shotId,
        round: contest ? room.epoch("scores") : shot.round,
        shooter: shot.shooter,
        colorIndex: shot.colorIndex,
        ...(contest ? { challenge: true } : { points }),
        end: hoop.end,
      });
    }
    e.data = undefined;
  },
};
