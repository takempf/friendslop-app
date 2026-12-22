import { MathUtils, Vector3 } from "three";
import { POOL } from "@/constants/lab";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { WEAPONS } from "@/gameplay/equipment/weapons";

const rifle = WEAPONS.dragon;
const burstTicks = Math.round((rifle.magazine * rifle.interval) / PHYSICS_STEP);
const boxes = Math.round(0.5 / PHYSICS_STEP);
// The two-second sidestep in timberView must finish before the second
// burst, even when the rifle reloads faster than the player can move.
const crossing = Math.max(2, rifle.reloadSeconds + 0.2);
const wall = boxes + burstTicks + Math.ceil(crossing / PHYSICS_STEP);
export const timber = {
  boxes,
  wall,
  burstTicks,
  // Leave time for the last pieces to fall and the rifle to reload.
  seconds: (wall + burstTicks) * PHYSICS_STEP + 2.5,
};

// Work down the pyramid in a zigzag. Shoot through the opening in each
// front panel to reach the back. As the base crates skid away, aim a
// little above their original floor so the shots still drop into them.
const stack = [
  [0, 1.91, 4],
  [-0.39, 1.15, 4],
  [0.39, 1.15, 4],
  [0.78, 0.33, 4],
  [0.78, 0.15, 2],
  [0, 0.39, 4],
  [0, 0.15, 2],
  [-0.78, 0.39, 4],
  [-0.78, 0.15, 2],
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
  focus.set(-16, stack[0][1], -26.5);
  for (const [offset, y, rounds] of stack) {
    if (at)
      focus.lerp(
        next.set(-16, y, -26.5 + offset),
        ease(boxTime, at - 0.19, at - 0.09),
      );
    at += rounds * rifle.interval;
  }
  // Pull the sight down as recoil builds. The live weapon still handles
  // each impulse, tracking lag and ballistic contact.
  focus.y -= 0.25 * ease(boxTime, 0, 0.13);
  focus.z -= 0.15 * ease(boxTime, 0.9, 2.1);
  // Cross one plank every two shots, adjusting the lead as recoil builds.
  const x = POOL.x - 2.35;
  const sweep = MathUtils.clamp(wallTime, 0, 2.105);
  const side =
    -1.2 +
    sweep * 1.2 +
    0.032 +
    0.11 * ease(wallTime, 0.14, 0.58) -
    0.165 * ease(wallTime, 0.69, 1.0) +
    0.095 * ease(wallTime, 1.05, 1.22);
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

  // Lean into the climb as the arms tire, then ease off during each reload.
  const age = wallTime >= 0 ? wallTime : boxTime;
  const pull =
    (0.13 * ease(age, 0.25, 1.15) + 0.04 * ease(age, 0.9, 2.1)) *
    (1 - ease(age, 3, 3.8));
  const distance = Math.hypot(focus.x - eye.x, focus.z - eye.z);
  const pitch = Math.atan2(focus.y - eye.y, distance);
  focus.y = eye.y + distance * Math.tan(pitch - pull);
}
