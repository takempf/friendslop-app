import { expect, it } from "vitest";
import { BOARD_FACE, HOOPS, COURT } from "@/constants/basketball";
import { shotValue } from "@/games/basketball/scoring";
import { courtLines as lines } from "./floorPaint";

it.each(HOOPS)(
  "scores both sides of the arc, joins and corner straights at end $end",
  (hoop) => {
    const points = (x: number, z: number) =>
      shotValue(hoop, COURT.x + hoop.end * z, COURT.z + x);
    const outside = lines.arc + lines.width / 2;
    const corner = lines.corner + lines.width / 2;
    const join = Math.acos(corner / outside);
    for (const sign of [-1, 1]) {
      for (const angle of [join, join + 0.02, Math.PI / 4, Math.PI / 2]) {
        const score = (r: number) =>
          points(
            sign * r * Math.cos(angle),
            Math.abs(hoop.rim.x - COURT.x) - r * Math.sin(angle),
          );
        expect(score(outside - 0.005)).toBe(2);
        expect(score(outside + 0.005)).toBe(3);
      }
      for (const z of [lines.baseline, Math.abs(hoop.rim.x - COURT.x)]) {
        expect(points(sign * (corner - 0.005), z)).toBe(2);
        expect(points(sign * (corner + 0.005), z)).toBe(3);
      }
    }
  },
);

it("anchors the boundary, lane, free throw and restricted area to the basket", () => {
  const foot = 0.3048;
  expect(lines.sideline * 2).toBeCloseTo(50 * foot);
  expect(lines.baseline * 2).toBeCloseTo(94 * foot);
  expect(lines.lane * 2).toBeCloseTo(16 * foot);
  expect(lines.baseline - lines.freeThrow).toBeCloseTo(19 * foot);
  expect(BOARD_FACE - lines.freeThrow).toBeCloseTo(15 * foot);
  expect(lines.restricted).toBeCloseTo(4 * foot);
  expect(lines.width).toBeCloseTo(foot / 6);
});
