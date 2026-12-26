import { COURT, GOAL_BAY } from "@/constants/basketball";
import { LAB } from "@/constants/lab";
import { RANGE } from "@/constants/range";
import { gates, roofDepth } from "../fixtures/fixtures";
import { labBackDepth } from "../fixtures/lab";
import { rangeBackDepth } from "../fixtures/range";
import type { Room, Zone } from "../layout";
import { wallDepth } from "./fluting";

// Carry the outside faces below the cliff lip and the recessed lab pool.
const base = -3;
const sillDepth = 0.2;

function pour(
  room: Room,
  [x0, x1]: [number, number],
  [z0, z1]: [number, number],
  bottom = base,
  top = room.ceiling + roofDepth,
) {
  const block = room.solid(
    "concrete",
    [(x0 + x1) / 2, (bottom + top) / 2, (z0 + z1) / 2],
    [x1 - x0, top - bottom, z1 - z0],
  );
  block.exterior = true;
  return block;
}

export function enclose(building: Record<Zone, Room>) {
  // Follow the underside of each floor, including both steps of the lab.
  for (const room of Object.values(building))
    for (const {
      center: [x, y, z],
      size: [w, h, d],
    } of room.slabs)
      pour(
        room,
        [x - w / 2, x + w / 2],
        [z - d / 2, z + d / 2],
        base,
        y - h / 2,
      );

  const { atrium, court, range, lab } = building;
  const east = atrium.floor.center[0] + atrium.floor.size[0] / 2;
  const galleryRoof = atrium.ceiling + roofDepth;
  const { x, z, halfLength, halfWidth, entryZ, entryWallDepth } = COURT;
  const glass = z + halfWidth;
  const westEnd = x - halfLength - 2 * wallDepth;
  const eastEnd = x + halfLength + 2 * wallDepth;
  const entry = entryZ - entryWallDepth;
  const gallerySide = entry - entryWallDepth;
  // Support the goal piers outside the playing surface. The glass stays
  // clear to floor level with a short concrete sill on the cliff side.
  pour(court, [westEnd, eastEnd], [glass, glass + sillDepth], base, 0);
  for (const end of [-1, 1]) {
    const edge = x + end * halfLength;
    const start = Math.min(edge, edge + end * wallDepth);
    pour(court, [start, start + wallDepth], [entryZ, glass], base, 0);
    const outer = start + end * wallDepth;
    pour(court, [outer, outer + wallDepth], [entry, glass]);
  }
  // The west rack backs onto the lab. Only the east return and the strip
  // above the gallery roof need a second wall behind the court entrance.
  pour(court, [east, eastEnd], [gallerySide, entryZ], base, 0);
  const face = pour(court, [east, eastEnd], [gallerySide, entry], 0);
  face.formHeight = GOAL_BAY.sill / 2;
  pour(court, [LAB.entrance, east], [gallerySide, entry], galleryRoof);

  const side = RANGE.wallInset;
  const left = RANGE.x - RANGE.halfWidth - side;
  const right = RANGE.x + RANGE.halfWidth + side;
  const west = left - 2 * side;
  const outer = right + 2 * side;
  const back = RANGE.back - rangeBackDepth / 2;
  const front = RANGE.entrance + gates.range.depth / 2;
  const galleryEnd = front + gates.range.depth;
  pour(range, [west, left], [back, front]);
  pour(range, [right, outer], [back, front]);
  pour(range, [west, outer], [back - rangeBackDepth, back]);
  pour(range, [east, outer], [front, galleryEnd]);
  pour(range, [LAB.entrance, east], [front, galleryEnd], galleryRoof);
  pour(atrium, [east, east + sillDepth], [galleryEnd, gallerySide], base, 0);

  // Follow the tall hall around both shoulders. Above the adjoining
  // roofs the shared partitions become exterior walls again.
  const rear = LAB.back - labBackDepth / 2;
  const shoulder = LAB.hall + wallDepth / 2;
  const hallEnd = shoulder + wallDepth;
  const depth = LAB.halfWidth + wallDepth / 2;
  const north = LAB.z - LAB.entryHalfWidth - wallDepth / 2;
  const south = entry + (entry - (LAB.z + LAB.entryHalfWidth - wallDepth / 2));
  const gate = LAB.entrance + gates.lab.depth / 2;
  pour(
    lab,
    [rear - labBackDepth, rear],
    [LAB.z - depth - wallDepth, LAB.z + depth + wallDepth],
  );
  for (const s of [-1, 1]) {
    const edge = LAB.z + s * depth;
    const start = Math.min(edge, edge + s * wallDepth);
    pour(lab, [rear, hallEnd], [start, start + wallDepth]);
  }
  pour(lab, [shoulder, hallEnd], [LAB.z - depth, north]);
  pour(lab, [shoulder, hallEnd], [entry, LAB.z + depth]);
  pour(lab, [hallEnd, west], [north - wallDepth, north]);
  pour(
    lab,
    [west, gate],
    [north - wallDepth, north],
    range.ceiling + roofDepth,
  );
  pour(lab, [hallEnd, gate], [entry, south], court.ceiling + roofDepth);
  pour(
    lab,
    [gate, gate + gates.lab.depth],
    [north - wallDepth, south],
    galleryRoof,
  );
}
