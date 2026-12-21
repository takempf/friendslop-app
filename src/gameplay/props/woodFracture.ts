import { Vector2, Vector3 } from "three";
import { randomStream } from "@/world/summit/architecture/geometry";
import type { Sheet } from "./crate";
import { grainOffset, impactPlane, planPlywood } from "./plywood";

export const maxPieces = 9;
export type BreakCause = "shot" | "blast";

function measure(points: Vector2[]) {
  const center = new Vector2();
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const cross = a.cross(b);
    area += cross;
    center.addScaledVector(a, cross).addScaledVector(b, cross);
  }
  return { points, area: area / 2, center: center.divideScalar(3 * area) };
}

// Split a sheet on a common line. Keep the chip-sized tips attached to the
// larger section instead of creating very thin rigid bodies at glancing hits.
function split(points: Vector2[], p: Vector2, slope: Vector2) {
  const left: Vector2[] = [],
    right: Vector2[] = [];
  const distance = (v: Vector2) =>
    (v.x - p.x) * slope.y - (v.y - p.y) * slope.x;
  let a = points[points.length - 1],
    da = distance(a);
  for (const b of points) {
    const db = distance(b);
    if ((da > 1e-7 && db < -1e-7) || (da < -1e-7 && db > 1e-7)) {
      const crossing = a.clone().lerp(b, da / (da - db));
      left.push(crossing);
      right.push(crossing);
    }
    if (db <= 1e-7) left.push(b);
    if (db >= -1e-7) right.push(b);
    a = b;
    da = db;
  }
  if (left.length < 3 || right.length < 3) return;
  const halves = [measure(left), measure(right)];
  if (halves.every((h) => h.area > 0.006)) return halves;
}

function tear(
  outline: Vector2[],
  strike: Vector2,
  random: () => number,
  limit: number,
) {
  let cells = [measure(outline)];
  const hit = strike.clamp(outline[0], outline[2]);
  // Long boards split lengthwise into slivers. Allow a wider spread on
  // square sheets so the crack still travels across the face.
  const spread = Math.min(1, (3 * outline[2].x) / outline[2].y);
  const grain = new Vector2((random() - 0.5) * 0.45 * spread, 1);
  // Two intersecting tears locate the entrance wound. At an edge, aim
  // one tear into the sheet so a grazing round still opens the corner.
  const first = split(outline, hit, grain) ?? split(outline, hit, hit);
  if (first) cells = first;
  const cross = new Vector2(1, random() - 0.5);
  cells = cells.flatMap((cell) => split(cell.points, hit, cross) ?? [cell]);

  // Follow the grain out from the impact. Leave the other sheets attached.
  while (cells.length < limit) {
    cells.sort((a, b) => b.area - a.area);
    const { points, center } = cells[0];
    const pivot = center
      .clone()
      .lerp(points[Math.floor(random() * points.length)], 0.32 * random());
    const direction = new Vector2((random() - 0.5) * 0.81 * spread, 1);
    const halves = split(points, pivot, direction);
    if (!halves) break;
    cells.splice(0, 1, ...halves);
  }
  return cells;
}

// Resolve a hit in body space so a moving board fractures on the same
// face and along the same grain on all clients.
export function fractureSheet(
  face: Sheet,
  hit: Vector3,
  memberId = 0,
  cause: BreakCause = "shot",
) {
  const surface = {
    ...face,
    shift: grainOffset(memberId, new Vector2()).add(face.shift),
  };
  const seed =
    Math.imul(memberId, 0x9e3779b1) ^
    Math.round(hit.x * 1000) ^
    Math.imul(Math.round(hit.y * 1000), 131) ^
    Math.imul(Math.round(hit.z * 1000), 8191);
  // Changing the number of cosmetic fibres must not change the physical
  // shape of the next panel or its initial velocity.
  const random = randomStream(seed);
  const fray = randomStream(seed ^ 0x5eed);
  const local = hit.clone().applyQuaternion(face.rotation.clone().invert());
  // Distributed pressure tears off broad sections. Keep the main splits
  // and omit the fine cuts around a bullet puncture for simultaneous breaks.
  const blast = cause === "blast";
  const strike = new Vector2(local.x, local.y);
  const pieces = tear(face.outline, strike, random, blast ? 4 : maxPieces).map(
    ({ points, center, area }) => {
      const half = new Vector3(0, 0, face.depth / 2);
      for (const point of points) {
        half.x = Math.max(half.x, Math.abs(point.x - center.x));
        half.y = Math.max(half.y, Math.abs(point.y - center.y));
      }
      // Small, short chips can use boxes. Fit all four corners inside the
      // split polygon so neighbours never start by pushing one another apart.
      let inset = 0;
      if (area < 0.035 && Math.max(half.x, half.y) < 0.4) {
        inset = 1;
        for (let i = 0; i < points.length; i++) {
          const a = points[i],
            b = points[(i + 1) % points.length];
          const nx = b.y - a.y,
            ny = a.x - b.x;
          const reach = Math.abs(nx) * half.x + Math.abs(ny) * half.y;
          if (reach > 0)
            inset = Math.min(
              inset,
              (nx * (a.x - center.x) + ny * (a.y - center.y)) / reach,
            );
        }
      }
      // Keep the precise core on long boards and sharply tapered wedges.
      let hull;
      if (inset < 0.48) {
        hull = new Float32Array(points.length * 6);
        let i = 0;
        for (const point of points) {
          for (const side of [-1, 1]) {
            hull[i++] = 0.97 * (point.x - center.x);
            hull[i++] = 0.97 * (point.y - center.y);
            hull[i++] = side * half.z * 0.97;
          }
        }
      }
      return {
        center: new Vector3(center.x, center.y, face.offset).applyQuaternion(
          face.rotation,
        ),
        rotation: face.rotation,
        half,
        volume: area * face.depth,
        hull,
        inset,
        plan: planPlywood(surface, points, center, blast ? 6 : undefined),
      };
    },
  );
  const normal = blast
    ? face.normal.clone()
    : new Vector3(0, 0, 1).applyQuaternion(impactPlane(face, local).rotation);
  return { pieces, normal, random, fray };
}
