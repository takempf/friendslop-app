import { Euler, Quaternion, Vector3 } from "three";
type XYZ = [number, number, number];
export const frameBlend = (dt: number, factor = 0.2) =>
  1 - (1 - factor) ** (60 * Math.max(0, dt));
/** Epoch milliseconds on the monotonic timer that also drives simulation.
 * Use it for every time that is shared or compared with a step. Date.now can
 * drift from it by seconds or hours after sleep or a clock correction. */
export const networkTime = () => performance.timeOrigin + performance.now();

/** Age in local seconds. Offset is local minus owner in milliseconds (zero
 * until sync, or for cues already translated at receipt). Allow a little
 * clock jitter. An impossible age is past every animation, never frame zero. */
export function ownerAge(now: number, stamp: unknown, offsetMs = 0) {
  if (typeof stamp !== "number") return Infinity;
  const age = now - stamp - offsetMs / 1000;
  return Number.isFinite(age) && age >= -0.25 ? Math.max(0, age) : Infinity;
}

/** Local minus remote time. Prefer the least delayed round trip. */
export class PeerClock {
  private peers = new Map<
    number,
    { sent: number; received: number; offset: number; rtt: number }
  >();
  observe(id: number, sent: number, received: number, echo?: [number, number]) {
    const prev = this.peers.get(id);
    if (
      !Number.isFinite(received) ||
      !Number.isFinite(sent) ||
      (prev && sent <= prev.sent)
    )
      return false;
    let offset = prev?.offset ?? received - sent,
      rtt = prev?.rtt ?? Infinity;
    if (echo) {
      const [a, b] = echo;
      const trip = received - a - (sent - b);
      if (trip >= 0 && trip < Math.min(3000, rtt + 2)) {
        offset = (a - b + received - sent) / 2;
        rtt = trip;
      }
    }
    this.peers.set(id, { sent, received, offset, rtt });
    return true;
  }
  echoes() {
    const result: Record<number, [number, number]> = {};
    for (const [id, { sent, received }] of this.peers)
      result[id] = [sent, received];
    return result;
  }
  offset(id: number) {
    return this.peers.get(id)?.offset ?? 0;
  }
  remove(id: number) {
    this.peers.delete(id);
  }
}

/** Arrival jitter controls visual delay. Freeze at the newest sample on loss. */
export class MotionHistory {
  private samples: { at: number; p: Vector3; q: Quaternion }[] = [];
  private arrival = 0;
  private jitter = 0;
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  push(at: number, arrival: number, p: XYZ, r: XYZ) {
    const last = this.samples.at(-1);
    if (last && at <= last.at) return;
    const point = new Vector3(...p);
    if (last && (point.distanceToSquared(last.p) > 25 || at - last.at > 500))
      this.samples.length = 0;
    else if (last)
      this.jitter +=
        0.125 *
        (Math.abs(arrival - this.arrival - (at - last.at)) - this.jitter);
    this.arrival = arrival;
    this.samples.push({
      at,
      p: point,
      q: new Quaternion().setFromEuler(new Euler(...r)),
    });
    if (this.samples.length > 8) this.samples.shift();
  }
  sample(now: number) {
    const last = this.samples.at(-1);
    if (!last) return false;
    const at = now - Math.min(150, 50 + 2 * this.jitter);
    while (this.samples.length > 1 && this.samples[1].at <= at)
      this.samples.shift();
    const [a, b] = this.samples;
    this.position.copy(a.p);
    this.rotation.copy(a.q);
    if (b) {
      const f = Math.max(0, (at - a.at) / (b.at - a.at));
      this.position.lerp(b.p, f);
      this.rotation.slerp(b.q, f);
    }
    return true;
  }
}
