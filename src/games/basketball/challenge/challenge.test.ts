import { expect, it } from "vitest";
import { COURT, HOOPS } from "@/constants/basketball";
import { REFILL_MS, ThreePointChallenge, shootingSpots } from "./challenge";
import { shotValue } from "@/games/basketball/scoring";

const hoop = HOOPS[0];

function round() {
  const game = new ThreePointChallenge();
  game.begin(hoop);
  game.advance(0, game.current);
  game.advance(3000, game.current);
  return game;
}

it("mirrors the route and keeps every release zone in bounds and beyond the painted line", () => {
  const near = shootingSpots(hoop);
  const far = shootingSpots(HOOPS[1]);
  expect(near).toHaveLength(7);
  for (const [i, spot] of near.entries()) {
    expect(spot.x + far[i].x).toBeCloseTo(2 * COURT.x);
    expect(spot.z).toBeCloseTo(far[i].z);
    for (let j = 0; j < 360; j++) {
      const angle = (j * Math.PI) / 180;
      const x = spot.x + spot.radius * Math.cos(angle);
      const z = spot.z + spot.radius * Math.sin(angle);
      expect(x).toBeLessThan(COURT.x);
      expect(Math.abs(x - COURT.x)).toBeLessThan(COURT.baseline);
      expect(Math.abs(z - COURT.z)).toBeLessThan(COURT.sideline);
      expect(shotValue(hoop, x, z)).toBe(3);
    }
  }
});

it("waits for the first corner before counting down and only consumes on-spot releases", () => {
  const game = new ThreePointChallenge();
  game.begin(hoop);
  const { x, z } = game.current;
  game.advance(45000, game.spots[1]);
  expect(game.phase).toBe("ready");
  game.advance(46000, game.current);
  expect(game.seconds).toBe(3);
  game.advance(48999, game.current);
  expect(game.release("early", [x, z])).toBe(false);
  game.advance(49000, game.current);
  expect(game.seconds).toBe(70);
  expect(game.phase).toBe("shooting");
  game.advance(50000, COURT);
  expect(game.release("outside", [COURT.x, COURT.z])).toBe(false);
  game.advance(50000 + REFILL_MS - 1, COURT);
  expect(game.canRefill).toBe(false);
  game.advance(50000 + REFILL_MS, COURT);
  expect(game.canRefill).toBe(true);
  // In the air beyond the marker, the grounded takeoff still qualifies.
  expect(game.release("jump", [x, z])).toBe(true);
  expect(game.attempts).toBe(1);
  expect(game.current.attempts).toBe(1);
  game.made("outside", hoop.end);
  game.made("early", hoop.end);
  game.made("jump", -hoop.end);
  expect(game.points).toBe(0);
  game.made("jump", hoop.end);
  game.made("jump", hoop.end);
  expect(game.points).toBe(1);
});

it("ends at 27 releases and awards 40 for a perfect round, even with delayed money balls", () => {
  const game = round();
  let now = 3000;
  let previous: string | undefined;
  for (let shot = 1; shot <= 27; shot++) {
    const spot = game.current;
    game.advance(now, spot);
    expect(game.release(String(shot), [spot.x, spot.z])).toBe(true);
    if (previous) game.made(previous, hoop.end);
    previous = String(shot);
    now += 1800;
  }
  expect(game.phase).toBe("settling");
  expect(game.attempts).toBe(27);
  expect(game.points).toBe(38);
  game.advance(now, COURT);
  expect(game.canRefill).toBe(false);
  expect(game.release("extra", [COURT.x, COURT.z])).toBe(false);
  game.made("27", hoop.end);
  game.advance(now + 20, COURT);
  expect(game.phase).toBe("result");
  expect(game.spots.map((s) => s.makes)).toEqual([5, 5, 1, 5, 1, 5, 5]);
  expect(game.spots.map((s) => s.points)).toEqual([6, 6, 3, 10, 3, 6, 6]);
  expect(game.points).toBe(40);
});

it("advances on misses, credits the original spot and settles a buzzer beater once", () => {
  const game = round();
  const corner = game.current;
  for (let i = 1; i <= 5; i++) {
    game.advance(3000 + i * 1000, corner);
    game.release(String(i), [corner.x, corner.z]);
    if (i === 1) game.made(String(i), hoop.end);
  }
  const wing = game.current;
  game.advance(9000, wing);
  game.made("2", hoop.end); // already expired
  game.made("5", hoop.end);
  expect(corner).toMatchObject({ attempts: 5, makes: 2, points: 3 });
  expect(wing.makes).toBe(0);
  game.advance(72999, wing);
  expect(game.release("last", [wing.x, wing.z])).toBe(true);
  game.advance(73000, wing);
  expect(game.seconds).toBe(0);
  expect(game.phase).toBe("settling");
  expect(game.release("late", [wing.x, wing.z])).toBe(false);
  game.made("late", hoop.end);
  game.made("last", hoop.end);
  game.advance(75000, wing);
  expect(game.phase).toBe("result");
  expect(game.attempts).toBe(6);
  expect(game.points).toBe(4);
  game.advance(87000, wing);
  expect(game.phase).toBe("idle");
});

it("expires misses and discards pending shots on cancellation, leaving the court or starting over", () => {
  const game = round();
  const corner = game.current;
  game.advance(72999, corner);
  game.release("miss", [corner.x, corner.z]);
  game.advance(75999, corner);
  game.made("miss", hoop.end);
  expect(game.phase).toBe("result");
  expect(game.points).toBe(0);
  game.begin(hoop);
  game.advance(80000, corner);
  game.advance(83000, corner);
  game.release("old", [corner.x, corner.z]);
  game.advance(84000, { x: COURT.x, z: COURT.entryZ - 0.1 });
  expect(game.active).toBe(false);
  game.begin(hoop);
  game.made("old", hoop.end);
  expect(game.points).toBe(0);
  expect(game.current.attempts).toBe(0);
  game.cancel();
  expect(game.phase).toBe("idle");
});
