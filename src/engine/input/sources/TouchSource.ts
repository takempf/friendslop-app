import type { ButtonAction, InputFrame } from "@/engine/input/actions";
import type { InputEvents, InputSource } from "@/engine/input/InputSource";
import { getSettings } from "@/engine/input/preferences";
type Role = "move" | "look" | ButtonAction;
type Contact = { id: number; role: Role; x: number; y: number };
export class TouchSource implements InputSource {
  readonly id = "touch";
  private contacts = new Map<number, Contact>();
  private events?: InputEvents;
  private x = 0;
  private y = 0;
  private yaw = 0;
  private pitch = 0;
  connect(events?: InputEvents) {
    this.events = events;
    return () => {
      this.events = undefined;
      this.reset();
    };
  }
  begin(id: number, role: Role, x: number, y: number, time: number) {
    if (!this.events?.isGameplayActive() || this.contacts.has(id)) return;
    for (const other of this.contacts.values()) if (other.role === role) return;
    this.contacts.set(id, { id, role, x, y });
    if (role !== "move" && role !== "look")
      this.events.button(role, true, time);
  }
  move(id: number, x: number, y: number, time: number) {
    const c = this.contacts.get(id);
    if (!c) return;
    const dx = x - c.x,
      dy = y - c.y;
    if (c.role === "move") {
      const length = Math.max(50 * getSettings().size, Math.hypot(dx, dy));
      this.x = dx / length;
      this.y = dy / length;
      this.events?.move?.(this.x, this.y, time);
      return { x: c.x, y: c.y, dx: this.x, dy: this.y };
    }
    if (c.role === "look" || c.role === "chargeThrow" || c.role === "aim") {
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
  end(id: number, time: number) {
    const c = this.contacts.get(id);
    if (!c) return;
    this.contacts.delete(id);
    if (c.role === "move") {
      this.x = this.y = 0;
      this.events?.move?.(0, 0, time);
    } else if (c.role !== "look") this.events?.button(c.role, false, time);
  }
  interrupt() {
    if (this.contacts.size) this.events?.cancel();
  }
  cancel(id: number) {
    if (this.contacts.has(id)) this.events?.cancel();
  }
  reset() {
    this.contacts.clear();
    this.x = this.y = this.yaw = this.pitch = 0;
  }
  sample(frame: InputFrame) {
    frame.moveX += this.x;
    frame.moveY += this.y;
    frame.lookYaw += this.yaw;
    frame.lookPitch += this.pitch;
    this.yaw = this.pitch = 0;
    for (const { role } of this.contacts.values())
      if (role !== "move" && role !== "look") frame.buttons[role] = true;
  }
}
export const touchSource = new TouchSource();
