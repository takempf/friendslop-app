import type { InputFrame } from "./actions";

const radians = Math.PI / 180;
const staleMs = 300;

// A small rest zone absorbs hand tremor. Larger deflections turn continuously
// so the player can look behind them without changing their grip.
function response(angle: number) {
  const deflection = Math.min(
    1,
    Math.max(0, (Math.abs(angle) / radians - 2.5) / 22.5),
  );
  return Math.sign(angle) * deflection ** 1.5;
}

export class TiltLook {
  private last = -Infinity;
  private rotation = 0;
  private sign = 1;
  private roll = 0;
  private pitch = 0;
  private horizontal = 0;
  private vertical = 0;

  reset() {
    this.last = -Infinity;
    this.horizontal = this.vertical = 0;
  }

  read(
    gravity: DeviceMotionEventAcceleration | null,
    rotation: number,
    now = performance.now(),
  ) {
    if (!gravity) return false;
    const { x, y, z } = gravity;
    if (x === null || y === null || z === null) return false;
    const magnitude = Math.hypot(x, y, z);
    // Ignore missing sensors, free fall and sharp bumps.
    if (!(magnitude > 7 && magnitude < 13)) return false;
    const angle = rotation * radians;
    const right = x * Math.cos(angle) - y * Math.sin(angle);
    const up = y * Math.cos(angle) + x * Math.sin(angle);
    const dt = now - this.last;
    const neutral = dt > staleMs || dt < 0 || rotation !== this.rotation;
    if (neutral) {
      // Some devices report gravity, others report the force opposing it.
      // In a normal grip the display faces up or towards the player.
      this.sign = (Math.abs(up) > Math.abs(z) ? up : z) < 0 ? -1 : 1;
      this.rotation = rotation;
    }
    this.last = now;
    const roll = Math.atan2(this.sign * right, Math.hypot(up, z));
    const pitch = Math.atan2(this.sign * up, this.sign * z);
    if (neutral) {
      this.roll = roll;
      this.pitch = pitch;
      this.horizontal = this.vertical = 0;
    } else {
      const blend = 1 - Math.exp(-dt / 55);
      const delta = pitch - this.pitch;
      this.horizontal += (roll - this.roll - this.horizontal) * blend;
      this.vertical +=
        (Math.atan2(Math.sin(delta), Math.cos(delta)) - this.vertical) * blend;
    }
    return true;
  }

  sample(frame: InputFrame, dt: number, sensitivity: number, now?: number) {
    if (
      this.last === -Infinity ||
      (now ?? performance.now()) - this.last > staleMs
    )
      return;
    frame.lookYaw += response(this.horizontal) * 2.9 * dt * sensitivity;
    frame.lookPitch += response(this.vertical) * 1.9 * dt * sensitivity;
  }
}
