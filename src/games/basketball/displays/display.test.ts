import { expect, it } from "vitest";
import { standings } from "./display";

const local = { id: 5, name: "Player_517", colorIndex: 10, emojiIndex: 2 };
const peer = { id: 7, name: "Nova", colorIndex: 7, emojiIndex: 3 };

it("lists each connected player once, highest score first, preserving player identity", () => {
  const scores = new Map([
    [5, 8],
    [7, 14],
    [99, 20],
  ]);
  const players = standings(
    local,
    [peer, { ...local, name: "old" }, peer],
    scores,
  );
  expect(players).toEqual([
    { ...peer, points: 14 },
    { ...local, points: 8 },
  ]);
});

it("shows zero after a reset, with ties in the same order for each player", () => {
  expect(standings(local, [], new Map())).toEqual([{ ...local, points: 0 }]);
  const reset = standings(local, [peer], new Map());
  expect(reset).toEqual(standings(peer, [local], new Map()));
  expect(reset.map(({ points }) => points)).toEqual([0, 0]);
});
