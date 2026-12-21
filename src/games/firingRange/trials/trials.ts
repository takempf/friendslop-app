import {
  BULLSEYE_RADIUS_RATIO,
  inRange,
  LANES,
  LANE_TARGETS,
  RANGE,
  TARGET_RADIUS,
  TARGETS,
} from "@/constants/range";
import { Vector3 } from "three";
import type { Contact } from "@/world/summit/plates";
import type { SessionRecord } from "@/engine/networking/ISharedWorld";
import type { WeaponId } from "@/gameplay/equipment/weapons";

export const RANGE_SCOPE = "firing-range:v3";
export const TARGET_HP = 4;
export const BULLSEYE_DAMAGE = 2;
const BULLSEYE_POINTS = 10 * BULLSEYE_DAMAGE;
export const RUN_SECONDS = 60;
export const COUNTDOWN = 3;

export function formatTime(seconds: number) {
  return Math.max(0, seconds).toFixed(2) + " s";
}
export interface Trial extends SessionRecord {
  id: string;
  owner: number;
  name: string;
  weapon: WeaponId;
  lane: number;
  // A duration, so translating a remote clock never changes the result.
  elapsed?: number;
  bests: (number | null)[];
  start: number;
  end: number;
  status: "active" | "passed" | "failed" | "aborted";
  reason: string;
  shots: number;
  hits: number;
  score: number;
  destroyed: number;
  damage: number[];
  // Relative times survive the clock offset applied to a spectator's trial.
  impacts?: ((Contact & { elapsed: number; holes?: Contact[] }) | null)[];
  pendingMines: string[];
}
function onTarget(p: Contact) {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.hypot(p.x, p.y) <= TARGET_RADIUS + 0.001
  );
}
export function validHoles(holes: Contact[] | undefined) {
  return (
    holes === undefined ||
    (Array.isArray(holes) && holes.length < TARGET_HP && holes.every(onTarget))
  );
}
export function isTrial(t: Trial) {
  return (
    !!t &&
    typeof t.id === "string" &&
    Number.isSafeInteger(t.owner) &&
    typeof t.name === "string" &&
    Number.isFinite(t.start) &&
    Number.isFinite(t.end) &&
    t.start < t.end &&
    Number.isInteger(t.lane) &&
    !!LANE_TARGETS[t.lane] &&
    Array.isArray(t.bests) &&
    t.bests.length === LANES.length &&
    t.bests.every(
      (v) => v === null || (Number.isFinite(v) && v >= 0 && v <= RUN_SECONDS),
    ) &&
    (t.status === "passed"
      ? typeof t.elapsed === "number" &&
        t.elapsed >= 0 &&
        t.elapsed <= RUN_SECONDS &&
        t.bests[t.lane] !== null
      : t.elapsed === undefined) &&
    ["falcon9", "dragon", "cmp150"].includes(t.weapon) &&
    ["active", "passed", "failed", "aborted"].includes(t.status) &&
    [t.score, t.hits, t.shots, t.destroyed].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ) &&
    Array.isArray(t.damage) &&
    t.damage.length === TARGETS.length &&
    t.damage.every((n) => Number.isInteger(n) && n >= 0 && n <= TARGET_HP) &&
    t.damage.every((n, i) => !n || TARGETS[i].lane === t.lane) &&
    t.destroyed === t.damage.filter((n) => n === TARGET_HP).length &&
    (t.status === "passed") === (t.destroyed === LANE_TARGETS[t.lane].length) &&
    (t.impacts === undefined ||
      (Array.isArray(t.impacts) &&
        t.impacts.length === TARGETS.length &&
        t.impacts.every(
          (p) =>
            p === null ||
            (onTarget(p) &&
              Number.isFinite(p.elapsed) &&
              p.elapsed >= 0 &&
              p.elapsed <= t.end - t.start + 0.001 &&
              validHoles(p.holes)),
        ))) &&
    Array.isArray(t.pendingMines) &&
    t.pendingMines.every((id) => typeof id === "string")
  );
}
export function createTrial(
  owner: number,
  name: string,
  weapon: WeaponId,
  lane: number,
  now: number,
  bests: Trial["bests"] = LANES.map(() => null),
): Trial {
  const start = now + COUNTDOWN;
  return {
    id: `${owner}:${now}`,
    owner,
    name,
    weapon,
    lane,
    bests,
    start,
    end: start + RUN_SECONDS,
    status: "active",
    reason: "",
    shots: 0,
    hits: 0,
    score: 0,
    destroyed: 0,
    damage: TARGETS.map(() => 0),
    pendingMines: [],
  };
}
export function accuracy(trial: Trial): number {
  return trial.shots ? (100 * trial.hits) / trial.shots : 0;
}
export function finishTrial(trial: Trial, reason = ""): Trial {
  if (trial.status !== "active") return trial;
  return {
    ...trial,
    status: reason ? "aborted" : "failed",
    reason: reason || "Time up",
  };
}
/** Resolve each lane independently, with the same tie-break for every peer. */
export function activeTrial(
  records: Iterable<Trial>,
  now: number,
  connected: ReadonlySet<number>,
  lane: number,
): Trial | undefined {
  let winner: Trial | undefined;
  for (const t of records)
    if (
      t.lane === lane &&
      (t.status === "active" || t.status === "passed") &&
      now < t.end &&
      connected.has(t.owner) &&
      (!winner ||
        t.start < winner.start ||
        (t.start === winner.start && t.owner < winner.owner))
    )
      winner = t;
  return winner;
}
export function inFiringBay(p: { x: number; z: number }): boolean {
  return inRange(p) && p.z > RANGE.firingLine;
}
export interface RangeTarget {
  index: number;
  point: Vector3;
  angle: number;
  visible: boolean;
  damage: number;
  holes?: Contact[];
}
export function targetAt(
  index: number,
  trial: Trial | undefined,
  now: number,
): RangeTarget {
  const face = TARGETS[index];
  if (trial?.lane !== face.lane) trial = undefined;
  const damage = trial?.damage[index] ?? 0;
  const elapsed = trial ? Math.max(0, now - trial.start) : 0;
  // The longer lanes add lateral and then vertical travel. Keep faces
  // shootable throughout the sweep so a fast clear never depends on waiting.
  const moving = trial && face.lane > 0;
  const offset = index - face.lane;
  const far = moving && face.lane === 2;
  const angle = moving
    ? 0.65 * Math.sin(elapsed * (far ? 1.8 : 1.1) + offset * 1.6)
    : 0;
  return {
    index,
    point: new Vector3(
      face.x - (moving ? 0.8 * Math.sin(elapsed * 1.2 + offset * 2) : 0),
      face.y + (far ? 0.35 * Math.sin(elapsed * 1.6 + index) : 0),
      face.z + (far ? 2 * Math.sin(elapsed * 0.7 + index) : 0),
    ),
    angle,
    damage,
    holes: trial?.impacts?.[index]?.holes,
    visible:
      !trial ||
      (trial.status === "active" &&
        now >= trial.start &&
        now < trial.end &&
        damage < TARGET_HP),
  };
}
export interface TargetHit {
  index: number;
  points: number;
  damage: number;
  distance: number;
  point: Vector3;
  contact: Contact;
  bullet?: boolean;
}
export function damageAfterHit(previous: number, hit: TargetHit) {
  return Math.min(TARGET_HP, previous + hit.damage);
}
export function holesAfterHit(
  previous: Contact[] | undefined,
  hit: TargetHit,
  damage: number,
) {
  if (damage >= TARGET_HP) return;
  if (!hit.bullet) return previous;
  const { x, y } = hit.contact;
  return [...(previous ?? []), { x, y }];
}
/** Shared face test for shots and the center dot. Misses return -1.
 * Only shots need the contact coordinates for scoring and bullet holes. */
export function targetHitDistance(
  origin: Vector3,
  direction: Vector3,
  target: RangeTarget,
  limit = 100,
  contact?: Contact,
): number {
  if (!target.visible) return -1;
  const nx = Math.sin(target.angle),
    nz = Math.cos(target.angle);
  const denominator = direction.x * nx + direction.z * nz;
  // Back faces and edge-on plates cannot earn points.
  if (denominator >= -0.2) return -1;
  const dx = target.point.x - origin.x,
    dz = target.point.z - origin.z;
  const distance = (dx * nx + dz * nz) / denominator;
  if (distance < 0 || distance > limit) return -1;
  const x =
    (direction.x * distance - dx) * nz - (direction.z * distance - dz) * nx;
  const y = origin.y + direction.y * distance - target.point.y;
  if (x * x + y * y > TARGET_RADIUS ** 2) return -1;
  if (contact) {
    contact.x = x;
    contact.y = y;
  }
  return distance;
}

export function hitTarget(
  origin: Vector3,
  direction: Vector3,
  target: RangeTarget,
  limit = 100,
): TargetHit | null {
  const contact = { x: 0, y: 0 };
  const distance = targetHitDistance(origin, direction, target, limit, contact);
  if (distance < 0) return null;
  const radius = Math.hypot(contact.x, contact.y) / TARGET_RADIUS;
  const bullseye = radius <= BULLSEYE_RADIUS_RATIO;
  return {
    index: target.index,
    points: bullseye
      ? BULLSEYE_POINTS
      : radius <= 0.5
        ? 5
        : radius <= 0.8
          ? 2
          : 1,
    damage: bullseye ? BULLSEYE_DAMAGE : 1,
    distance,
    point: direction.clone().multiplyScalar(distance).add(origin),
    contact,
  };
}
export function recordShot(
  trial: Trial,
  hits: TargetHit[],
  now: number,
  addShot = true,
): Trial {
  if (trial.status !== "active" || now < trial.start || now >= trial.end)
    return trial;
  const next = {
    ...trial,
    shots: trial.shots + Number(addShot),
    damage: [...trial.damage],
  };
  const credited = new Set<number>();
  for (const hit of hits) {
    if (
      TARGETS[hit.index]?.lane !== trial.lane ||
      credited.has(hit.index) ||
      next.damage[hit.index] >= TARGET_HP
    )
      continue;
    if (!credited.size) next.hits++;
    credited.add(hit.index);
    if (!next.impacts || next.impacts === trial.impacts)
      next.impacts = trial.impacts?.slice() ?? TARGETS.map(() => null);
    const damage = damageAfterHit(next.damage[hit.index], hit);
    next.damage[hit.index] = damage;
    const holes = holesAfterHit(next.impacts[hit.index]?.holes, hit, damage);
    next.impacts[hit.index] = {
      ...hit.contact,
      elapsed: now - trial.start,
      ...(holes && { holes }),
    };
    next.score += hit.points;
    if (damage === TARGET_HP) next.destroyed++;
  }
  if (next.destroyed === LANE_TARGETS[trial.lane].length) {
    // Freeze on impact, including fractional bullet flight time. Keep the
    // faces down briefly so every peer can render the final shatter.
    next.status = "passed";
    // Two rounds may cross different faces in the same physics step.
    next.elapsed = Math.max(
      ...LANE_TARGETS[trial.lane].map((i) => next.impacts?.[i]?.elapsed ?? 0),
    );
    next.end = trial.start + next.elapsed + 1.5;
    next.bests = [...trial.bests];
    next.bests[trial.lane] = Math.min(
      next.elapsed,
      trial.bests[trial.lane] ?? Infinity,
    );
  }
  return next;
}
