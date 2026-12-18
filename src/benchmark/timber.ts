import { MathUtils, Vector3 } from "three";
import { POOL } from "@/constants/lab";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import { WEAPONS } from "@/games/firingRange/weapons";

const rifle = WEAPONS.dragon;
const burstTicks = Math.round((rifle.magazine * rifle.interval) / PHYSICS_STEP);
const boxes = Math.round(0.5 / PHYSICS_STEP);
const wall =
  boxes + burstTicks + Math.ceil((rifle.reloadSeconds + 0.2) / PHYSICS_STEP);
export const timber = {
  boxes,
  wall,
  burstTicks,
  // Leave time for the last pieces to fall and the rifle to reload.
  seconds: (wall + burstTicks) * PHYSICS_STEP + 2.5,
};

// Work down the pyramid in a zigzag. Shoot through the opening in each
// front panel to reach the back, then aim lower inside each bottom crate.
const stack = [
  [0, 1.91, 4],
  [-0.39, 1.15, 4],
  [0.39, 1.15, 4],
  [0.78, 0.39, 4],
  [0.78, -0.08, 2],
  [0, 0.39, 4],
  [0, -0.08, 2],
  [-0.78, 0.39, 4],
  [-0.78, -0.08, 2],
];
const next = new Vector3();

export function timberView(time: number, eye: Vector3, focus: Vector3) {
  const boxTime = time - boxes * PHYSICS_STEP;
  const wallTime = time - wall * PHYSICS_STEP;
  const ease = MathUtils.smoothstep;
  // Sidestep the stack during the magazine change, then close on the wall.
  eye.x = -12 - 11 * ease(boxTime, 3.38, 4.83);
  eye.z = -26.5 - 3.5 * ease(boxTime, 3, 3.78);
  let at = 0;
  let lead = 0.21;
  focus.set(-16, stack[0][1], -26.5);
  for (const [offset, y, rounds] of stack) {
    if (at)
      focus.lerp(
        next.set(-16, y, -26.5 + offset),
        ease(boxTime, at - lead, at - lead + 0.1),
      );
    at += rounds * rifle.interval;
    // Wait a little longer on the small exposed floor of each crate.
    lead = rounds === 2 ? 0.175 : 0.21;
  }
  // Pull the sight down as recoil builds. The live weapon still handles
  // each impulse, tracking lag and ballistic contact.
  focus.y -= 0.25 * ease(boxTime, 0, 0.13);
  // Cross one plank every two shots, leading the sight by 7 cm.
  const x = POOL.x - 2.35;
  const sweep = MathUtils.clamp(wallTime, 0, 2.105);
  const side = -1.2 + sweep * 1.2 + 0.072;
  const height = 1.25 - 0.27 * ease(wallTime, 0, 0.14);
  focus.lerp(next.set(x, height, -30 + side), ease(boxTime, 3.1, 4.37));
  // With the face clear, trace the exposed frame. Break the near post,
  // follow the rails as they swing down and finish on the far post.
  focus.lerp(next.set(x, 1.91, -28.625), ease(wallTime, 2.13, 2.27));
  focus.lerp(next.set(x, 1.61, -30.5), ease(wallTime, 2.31, 2.47));
  focus.lerp(next.set(x, -0.84, -31.13), ease(wallTime, 2.51, 2.558));
  focus.lerp(next.set(x, 0.16, -31.13), ease(wallTime, 2.57, 2.635));
  focus.lerp(next.set(x, 0.73, -31.46), ease(wallTime, 2.66, 2.75));
  focus.lerp(next.set(x, 0.6, -30), ease(wallTime, 3, 3.8));
}
