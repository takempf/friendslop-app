import type { ButtonAction, InputFrame } from "@/engine/input/actions";
import type { InputEvents, InputSource } from "@/engine/input/InputSource";
import { getSettings } from "@/engine/input/preferences";
import { shapeStick } from "../stick";
import { TiltLook } from "../tiltLook";

type Role = "move" | "look" | ButtonAction;
type Contact = {
  role: Role;
  x: number;
  y: number;
  tapUntil: number;
  travel: number;
};
const stickShape = { deadzone: 0.16, saturation: 1, curve: 1 };
export const stickRadius = 50;

export class TouchSource implements InputSource {
  readonly id = "touch";
  readonly tilt = new TiltLook();
  private contacts = new Map<number, Contact>();
  private events?: InputEvents;
  private x = 0;
  private y = 0;
  private yaw = 0;
  private pitch = 0;
  private sprinting = false;
  private latchedAim = false;
  get aiming() {
    return this.latchedAim || this.hasRole("aim");
  }
  get engaged() {
    return this.contacts.size > 0;
  }
  private hasRole(role: Role) {
    for (const c of this.contacts.values()) if (c.role === role) return true;
    return false;
  }
  connect(events?: InputEvents) {
    this.events = events;
    return () => {
      this.events = undefined;
      this.reset();
    };
  }
  begin(
    id: number,
    role: Role,
    x: number,
    y: number,
    time: number,
    onStick = true,
  ) {
    if (!this.events?.isGameplayActive() || this.contacts.has(id)) return;
    if (this.hasRole(role)) return;
    const tapUntil = role === "aim" || onStick ? time + 220 : -1;
    this.contacts.set(id, { role, x, y, tapUntil, travel: 0 });
    if (
      role !== "move" &&
      role !== "look" &&
      !(role === "aim" && this.latchedAim)
    )
      this.events.button(role, true, time);
  }
  move(id: number, x: number, y: number, time: number) {
    const c = this.contacts.get(id);
    if (!c) return;
    const dx = x - c.x,
      dy = y - c.y;
    if (c.role === "move") {
      const radius = stickRadius * getSettings().size;
      const travel = Math.hypot(dx, dy) / radius;
      if (travel > stickShape.deadzone) c.tapUntil = -1;
      [this.x, this.y] = shapeStick(dx / radius, dy / radius, stickShape);
      this.events?.move?.(this.x, this.y, time);
      if (!this.contacts.has(id)) return;
      // Separate thresholds keep the player from flickering between gaits.
      this.sprint(travel >= (this.sprinting ? 0.72 : 0.9), time);
      return { dx: this.x, dy: this.y, sprinting: this.sprinting };
    }
    if (
      c.role === "look" ||
      c.role === "chargeThrow" ||
      c.role === "fire" ||
      c.role === "aim"
    ) {
      if (c.role === "aim") c.travel += Math.hypot(dx, dy);
      const gain = 0.005 * getSettings().touch;
      this.yaw -= dx * gain;
      this.pitch -= dy * gain;
      c.x = x;
      c.y = y;
    }
  }
  role(id: number) {
    return this.contacts.get(id)?.role;
  }
  private sprint(active: boolean, time: number) {
    if (this.sprinting === active) return;
    this.sprinting = active;
    this.events?.button("sprint", active, time, "hold");
  }
  end(id: number, time: number, x?: number, y?: number) {
    const c = this.contacts.get(id);
    if (!c) return;
    this.contacts.delete(id);
    const tapped =
      time <= c.tapUntil &&
      c.travel + Math.hypot((x ?? c.x) - c.x, (y ?? c.y) - c.y) <=
        stickRadius * getSettings().size * stickShape.deadzone;
    if (c.role === "move") {
      this.x = this.y = 0;
      this.events?.move?.(0, 0, time);
      this.sprint(false, time);
      if (tapped && !this.hasRole("jump")) {
        this.events?.button("jump", true, time, "tap");
        this.events?.button("jump", false, time, "tap");
      }
    } else if (c.role === "aim") {
      // Free the action thumb for Fire or Throw. A hold or drag is momentary.
      this.latchedAim = tapped && !this.latchedAim;
      if (!this.latchedAim) this.events?.button("aim", false, time);
    } else if (c.role !== "look") this.events?.button(c.role, false, time);
  }
  interrupt() {
    if (this.engaged || this.latchedAim) this.events?.cancel();
  }
  cancel(id: number) {
    if (this.contacts.has(id)) this.events?.cancel();
  }
  reset() {
    this.contacts.clear();
    this.sprinting = false;
    this.latchedAim = false;
    this.tilt.reset();
    this.x = this.y = this.yaw = this.pitch = 0;
  }
  sample(frame: InputFrame, dt = 0) {
    frame.moveX += this.x;
    frame.moveY += this.y;
    frame.lookYaw += this.yaw;
    frame.lookPitch += this.pitch;
    this.tilt.sample(frame, dt, getSettings().touch);
    this.yaw = this.pitch = 0;
    if (this.sprinting) frame.buttons.sprint = true;
    if (this.latchedAim) frame.buttons.aim = true;
    for (const { role } of this.contacts.values())
      if (role !== "move" && role !== "look") frame.buttons[role] = true;
  }
}
export const touchSource = new TouchSource();
