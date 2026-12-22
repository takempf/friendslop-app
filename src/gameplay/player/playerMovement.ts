import { computeMoveDirection } from "@/engine/input/movementMath";
import type { InputCommand } from "@/gameplay/player/InputTimeline";

export const WALK_SPEED = 4.25;
export const SPRINT_SPEED = WALK_SPEED * 1.5;
const CROUCH_SPEED = WALK_SPEED * 0.5;
const JUMP_VELOCITY = 4.4;
const JUMP_CUT_MULT = 0.35;

/** One instance per local player. The view reads stance, but only a physics
 * command changes it. Vertical velocity otherwise belongs to Rapier. */
export class PlayerMovement {
  private sprintToggle = false;
  sprinting = false;
  crouching = false;

  reset() {
    this.sprintToggle = this.sprinting = this.crouching = false;
  }

  step(
    { frame, transitions, viewYaw, cancelled }: InputCommand,
    grounded: boolean,
    vertical: number,
  ) {
    if (cancelled) this.reset();
    const moving = Math.hypot(frame.moveX, frame.moveY) > 0.1;
    let canJump = grounded;
    for (const { action, down, gesture } of transitions) {
      if (action === "sprint" && down && moving)
        this.sprintToggle = gesture !== "hold" && !this.sprintToggle;
      if (action !== "jump") continue;
      // A quick press and release in one tick still makes a short hop.
      if (down && canJump) {
        vertical = JUMP_VELOCITY;
        canJump = false;
      } else if (!down && gesture !== "tap" && vertical > 0) {
        vertical *= JUMP_CUT_MULT;
      }
    }
    this.crouching = frame.buttons.crouch;
    if (!moving || this.crouching) this.sprintToggle = false;
    this.sprinting =
      moving && !this.crouching && (frame.buttons.sprint || this.sprintToggle);
    const speed = this.crouching
      ? CROUCH_SPEED
      : this.sprinting
        ? SPRINT_SPEED
        : WALK_SPEED;
    const velocity = computeMoveDirection(
      frame.moveX,
      frame.moveY,
      viewYaw,
      speed,
    );
    velocity.y = vertical;
    return velocity;
  }
}
