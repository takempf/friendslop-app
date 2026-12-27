import {
  RINGS,
  inRange,
  RANGE_MODES,
  WAVE_SIZE,
  RANGE,
  TARGET_RADIUS,
  TARGETS,
} from "@/constants/range";
import { Vector3 } from "three";
import type { Contact } from "@/world/summit/plates";
import type { SessionRecord } from "@/engine/networking/ISharedWorld";
import { isWeapon, type WeaponId } from "@/gameplay/equipment/weapons";

export const RANGE_SCOPE = "firing-range:v4";
export const TARGET_HP = 4;
export const BULLSEYE_DAMAGE = RINGS[0].damage;
export const COUNTDOWN = 3;
const RESULT_SECONDS = 1.5;

export function formatTime(seconds: number) {
  return Math.max(0, seconds).toFixed(2) + " s";
}
export interface Trial extends SessionRecord {
  id: string;
  owner: number;
  name: string;
  weapon: WeaponId;
  mode: number;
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
// Only the current wave participates in rendering, aim assist and collision.
// Indices are unique across waves so a stale aim lock cannot follow a new face.
const practice = [...TARGETS.keys()];
const waves = RANGE_MODES.map(({ targets }) =>
  Array.from({ length: targets.length / WAVE_SIZE }, (_, wave) =>
    Array.from({ length: WAVE_SIZE }, (_, i) => wave * WAVE_SIZE + i),
  ),
);
export function currentTargets(trial?: Trial) {
  if (!trial) return practice;
  const list = waves[trial.mode];
  return list[
    Math.min(Math.floor(trial.destroyed / WAVE_SIZE), list.length - 1)
  ];
}

export function isTrial(t: Trial) {
  const mode = RANGE_MODES[t?.mode];
  return (
    !!t &&
    typeof t.id === "string" &&
    Number.isSafeInteger(t.owner) &&
    typeof t.name === "string" &&
    Number.isFinite(t.start) &&
    Number.isFinite(t.end) &&
    t.start < t.end &&
    Number.isInteger(t.mode) &&
    !!mode &&
    t.end - t.start <=
      mode.seconds + (t.status === "passed" ? RESULT_SECONDS : 0) + 0.001 &&
    Array.isArray(t.bests) &&
    t.bests.length === RANGE_MODES.length &&
    t.bests.every(
      (v, i) =>
        v === null ||
        (Number.isFinite(v) && v >= 0 && v <= RANGE_MODES[i].seconds),
    ) &&
    (t.status === "passed"
      ? typeof t.elapsed === "number" &&
        t.elapsed >= 0 &&
        t.elapsed <= mode.seconds &&
        Math.abs(t.end - t.start - t.elapsed - RESULT_SECONDS) <= 0.001 &&
        t.bests[t.mode] !== null
      : t.elapsed === undefined) &&
    isWeapon(t.weapon) &&
    ["active", "passed", "failed", "aborted"].includes(t.status) &&
    [t.score, t.hits, t.shots, t.destroyed].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ) &&
    Array.isArray(t.damage) &&
    t.damage.length === mode.targets.length &&
    t.damage.every((n) => Number.isInteger(n) && n >= 0 && n <= TARGET_HP) &&
    t.damage.every((n, i) => {
      const wave = Math.floor(i / WAVE_SIZE);
      const current = Math.floor(t.destroyed / WAVE_SIZE);
      return wave === current || (wave < current ? n === TARGET_HP : n === 0);
    }) &&
    t.destroyed === t.damage.filter((n) => n === TARGET_HP).length &&
    (t.status === "passed") === (t.destroyed === mode.targets.length) &&
    (t.impacts === undefined ||
      (Array.isArray(t.impacts) &&
        t.impacts.length === mode.targets.length &&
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
  mode: number,
  now: number,
  bests: Trial["bests"] = RANGE_MODES.map(() => null),
): Trial {
  const start = now + COUNTDOWN;
  return {
    id: `${owner}:${now}`,
    owner,
    name,
    weapon,
    mode,
    bests,
    start,
    end: start + RANGE_MODES[mode].seconds,
    status: "active",
    reason: "",
    shots: 0,
    hits: 0,
    score: 0,
    destroyed: 0,
    damage: RANGE_MODES[mode].targets.map(() => 0),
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
/** All modes reserve the same station. Resolve concurrent starts identically on each peer. */
export function activeTrial(
  records: Iterable<Trial>,
  now: number,
  connected: ReadonlySet<number>,
): Trial | undefined {
  let winner: Trial | undefined;
  for (const t of records)
    if (
      (t.status === "active" ||
        (t.status === "passed" && t.end <= now + RESULT_SECONDS + 0.25)) &&
      t.start <= now + COUNTDOWN + 0.25 &&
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
  const face = (trial ? RANGE_MODES[trial.mode].targets : TARGETS)[index];
  const damage = trial?.damage[index] ?? 0;
  const elapsed = trial ? Math.max(0, now - trial.start) : 0;
  const moving = trial && trial.mode > 0;
  const far = trial?.mode === 2;
  // A phase offset between neighbours keeps the carriages apart even at
  // full travel. The last course also changes height and turns faster.
  const phase = (index - 1) * 1.1;
  const travel = moving
    ? (far ? 2.05 : 1.15) * Math.sin(elapsed * (far ? 2.15 : 1.2) + phase)
    : 0;
  const lift = far ? 0.7 * Math.sin(elapsed * 1.7 + index * 2) : 0;
  const angle = moving
    ? (far ? 0.55 : 0.3) * Math.sin(elapsed * (far ? 2 : 1) + (index - 2) * 1.6)
    : 0;
  return {
    index,
    point: new Vector3(face.x - travel, face.y + lift, face.z),
    angle,
    damage,
    holes: trial?.impacts?.[index]?.holes,
    visible:
      !trial ||
      (trial.status === "active" &&
        currentTargets(trial).includes(index) &&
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
  limit = Infinity,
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
  limit = Infinity,
): TargetHit | null {
  const contact = { x: 0, y: 0 };
  const distance = targetHitDistance(origin, direction, target, limit, contact);
  if (distance < 0) return null;
  const radius = Math.hypot(contact.x, contact.y) / TARGET_RADIUS;
  const ring = RINGS.find((zone) => radius <= zone.radius) ?? RINGS[2];
  return {
    index: target.index,
    points: ring.points,
    damage: ring.damage,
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
      !currentTargets(trial).includes(hit.index) ||
      credited.has(hit.index) ||
      next.damage[hit.index] >= TARGET_HP
    )
      continue;
    if (!credited.size) next.hits++;
    credited.add(hit.index);
    if (!next.impacts || next.impacts === trial.impacts)
      next.impacts = trial.impacts?.slice() ?? trial.damage.map(() => null);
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
  if (next.destroyed === trial.damage.length) {
    // Freeze on impact, including fractional bullet flight time. Keep the
    // faces down briefly so every peer can render the final shatter.
    next.status = "passed";
    // Two rounds may cross different faces in the same physics step.
    next.elapsed = Math.max(
      ...next.impacts!.map((impact) => impact?.elapsed ?? 0),
    );
    next.end = trial.start + next.elapsed + RESULT_SECONDS;
    next.bests = [...trial.bests];
    next.bests[trial.mode] = Math.min(
      next.elapsed,
      trial.bests[trial.mode] ?? Infinity,
    );
  }
  return next;
}
