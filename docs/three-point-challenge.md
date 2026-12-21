# 3-Point Challenge

With empty hands, choose **3-Point Challenge** beside either ball rack. The screen selects the hoop at that end. Face the court and follow the numbered floor markers from the corner nearest the entrance to the far corner. The clock waits until you reach the first marker, then gives you a three-second count-in.

## One round

Shoot up to **27 balls in 70 seconds**. Follow the amber pillar of light to the current spot. It fades as you step in so you can see the rim, and the floor marker turns green. A fresh ball appears in your hand 0.75 seconds after each release if one is available, so you can shoot again while the last ball is still in flight.

Aim at the rim and try releasing at about half power. Use a little less from the corners and a little more from the two deep spots. Hold Q on keyboard, RT on a controller or Throw on touch, then release to shoot.

| Spot | Location       | Attempts | Points per make | Maximum |
| ---- | -------------- | -------: | --------------- | ------: |
| 1    | Near corner    |        5 | 1, 1, 1, 1, 2   |       6 |
| 2    | Near wing      |        5 | 1, 1, 1, 1, 2   |       6 |
| 3    | Near deep shot |        1 | 3               |       3 |
| 4    | Top of the arc |        5 | 2 each          |      10 |
| 5    | Far deep shot  |        1 | 3               |       3 |
| 6    | Far wing       |        5 | 1, 1, 1, 1, 2   |       6 |
| 7    | Far corner     |        5 | 1, 1, 1, 1, 2   |       6 |
|      | **Total**      |   **27** |                 |  **40** |

This uses the [NBA contest's rack and bonus format](https://pr.nba.com/nba-all-stars-zach-lavine-karl-anthony-towns-fred-vanvleet-and-trae-young-headline-2022-mtn-dew-3-point-contest/) for one player. The all-money rack stays at the top so both halves offer the same route.

## What counts

- The last grounded position determines eligibility, so a jump shot can land outside the marker. An off-spot throw costs time and earns no credit. The player still has the same number of attempts at that spot.
- Move as soon as the last ball leaves your hand. The game saves the spot and value with the shot. Only the selected rim counts, and a ball can score once.
- The clock runs while moving and while menus are open. At zero or after release 27, the game stops feeding balls and lets the last eligible shots finish. Each shot has up to three seconds from release to go in.
- The display shows time, total points, attempts used, the next shot's value and where to go. The final card shows makes and attempts at each spot alongside the total score. For example, making the first and last shots at the near corner is 2/5 for 3 points.
- The challenge has 27 blue and white balls with gold seams. The eight regular balls stay available for free play. Rack resets and manual pickups leave competition balls alone.
- Released balls disappear only after they settle, even if you quit or the clock runs out. An unused ball in your hand disappears when the round ends. If simultaneous rounds use all 27 competition balls, the next one comes to you as soon as one settles. The clock keeps running.
- Choose **End challenge**, leave the court or switch to other equipment to quit. Restart at either screen. Challenge points are personal and separate from the regular court score.

## Implementation and checks

1. Give the existing court controls a second action. Preserve rack reset, direct clicks, focus and the other rooms' single-button screens.
2. Mirror the route from the selected rim using the same arc and corner dimensions as the floor paint. Use one definition for each marker and the release test.
3. Advance the round on the input clock. Reuse the existing pickup, throw, ownership and rim-crossing code. Give competition balls their own network IDs and wait for the physics engine to put a ball to sleep before reusing it.
4. Verify both ends, a perfect round, mixed makes, misses, jumps, wrong-hoop shots, the buzzer, cancellation, repeat play and multiplayer ball ownership in the CLI suites.
