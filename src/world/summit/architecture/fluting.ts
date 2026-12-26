import type { Point, Room } from "@/world/summit/layout";

export const fluteInset = 0.2;
export const wallDepth = 0.4;

// Express positions and sizes in the wall's depth, height and span axes.
const wallAxes = {
  x: (depth: number, y: number, along: number): Point => [depth, y, along],
  z: (depth: number, y: number, along: number): Point => [along, y, depth],
};

// One continuous backing and collision surface behind all the bays on a wall.
export function flutedBand(
  room: Room,
  [face, y, mid]: Point,
  end: -1 | 1,
  span: number,
  height: number,
  axis: "x" | "z" = "x",
  depth = wallDepth,
) {
  const at = wallAxes[axis];
  const inset = face + end * fluteInset;
  const backing = depth - fluteInset;
  const center = at(inset + (end * backing) / 2, y, mid);
  // Overlap the rounded joints and leave the textured face clear of the core.
  room.trim("concrete", center, at(backing - 0.04, height + 0.1, span));
  room.colliders.push({
    center,
    size: at(backing, height, span),
    restitution: 0.5,
    finish: "concrete",
  });
  return (along: number, width: number, flutes = Math.round(width / 0.156)) => {
    room.pieces.push({
      finish: "concrete",
      center: at(inset, y, along),
      size: at(0, height, width),
      flutes,
      end,
    });
  };
}

interface Wall {
  axis: "x" | "z";
  face: number;
  end: -1 | 1;
  mid: number;
  span: number;
  bays: number;
  pier: number;
  sill: number;
  head: number;
  startInset?: number;
}

// Full-height obsidian piers sit flush with the concrete above and below
// each recess. Keep the rib spacing consistent across different bay widths.
export function flutedWall(room: Room, wall: Wall) {
  const { axis, face, end, mid, span, bays, pier, sill, head } = wall;
  const at = wallAxes[axis];
  const depth = (d: number) => face + end * d;
  const pitch = (span - pier) / bays;
  const width = pitch - pier;
  const returnDepth = fluteInset + 0.05;
  const height = room.ceiling;
  const y = (sill + head) / 2;
  const panel = flutedBand(room, [face, y, mid], end, span, head - sill, axis);

  // Keep contacts continuous across the lower wall. Only the recessed
  // band needs separate collision faces for the piers and panels.
  for (const [bottom, top] of [
    [0, sill],
    [head, height],
  ]) {
    room.colliders.push({
      center: at(depth(wallDepth / 2), (bottom + top) / 2, mid),
      size: at(wallDepth, top - bottom, span),
      restitution: 0.5,
    });
  }
  // Bury rounded edges in the floor. Where the next wall is also recessed,
  // carry the first pier into the corner to close the side of that recess.
  const overlap = 0.04;
  for (let i = 0; i <= bays; i++) {
    const along = mid + (i - bays / 2) * pitch;
    const inset = i === 0 ? (wall.startInset ?? 0) : 0;
    const joint = i === 0 ? inset + overlap : 0;
    room.trim(
      "obsidian",
      at(depth(0.19), (height - overlap) / 2, along - joint / 2),
      at(0.38, height + overlap, pier + joint),
    );
    room.colliders.push({
      center: at(depth(fluteInset / 2), y, along - inset / 2),
      size: at(fluteInset, head - sill, pier + inset),
      restitution: 0.5,
      finish: "obsidian",
    });
  }
  for (let i = 0; i < bays; i++) {
    const along = mid + (i - (bays - 1) / 2) * pitch;
    room.trim(
      "concrete",
      at(depth(returnDepth / 2), (sill - overlap) / 2, along),
      at(returnDepth, sill + overlap, width),
    );
    room.trim(
      "concrete",
      at(depth(returnDepth / 2), (height + head) / 2, along),
      at(returnDepth, height - head, width),
    );
    panel(along, width);
  }
}
