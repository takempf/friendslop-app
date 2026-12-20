import type { Point, Room } from "./layout";

export const fluteInset = 0.2;

// One continuous backing and collision surface behind all the bays on a wall.
// Measure from the finished wall face, along the outward X axis.
export function flutedBand(
  room: Room,
  [face, y, z]: Point,
  end: -1 | 1,
  span: number,
  height: number,
) {
  const x = face + end * fluteInset;
  const backing = 0.4 - fluteInset;
  const center: Point = [x + (end * backing) / 2, y, z];
  // Overlap the rounded joints and leave the textured face clear of the core.
  room.trim("concrete", center, [backing - 0.04, height + 0.1, span]);
  room.colliders.push({
    center,
    size: [backing, height, span],
    restitution: 0.5,
    finish: "concrete",
  });
  return (at: number, width: number, flutes: number) => {
    room.pieces.push({
      finish: "concrete",
      center: [x, y, at],
      size: [0, height, width],
      flutes,
      end,
    });
  };
}
