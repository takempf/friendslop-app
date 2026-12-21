import { createContext } from "react";
import {
  COURT,
  THREE_POINT_ARC_RADIUS,
  THREE_POINT_CORNER,
  type Hoop,
} from "@/constants/basketball";

export const ROUND_SECONDS = 70;
export const REFILL_MS = 750;
const FLIGHT_MS = 3000;
const ordinary = [1, 1, 1, 1, 2];
const money = [2, 2, 2, 2, 2];
const deep = [3];

export function shootingSpots({ rim, end }: Hoop) {
  const corner = (COURT.sideline + THREE_POINT_CORNER) / 2;
  const arc = THREE_POINT_ARC_RADIUS + 0.7;
  const bonus = THREE_POINT_ARC_RADIUS + 6 * 0.3048;
  function spot(
    name: string,
    x: number,
    z: number,
    values: number[],
    radius = 0.65,
  ) {
    return {
      name,
      x: rim.x - end * x,
      z: rim.z + z,
      radius,
      values,
      attempts: 0,
      makes: 0,
      points: 0,
    };
  }
  function arcSpot(
    name: string,
    angle: number,
    distance: number,
    values: number[],
  ) {
    return spot(
      name,
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
      values,
    );
  }
  // The corner has only three feet of space between stripe and sideline.
  return [
    spot("Near corner", 1, -corner, ordinary, 0.45),
    arcSpot("Near wing", -Math.PI / 4, arc, ordinary),
    arcSpot("Near deep", -Math.PI / 8, bonus, deep),
    spot("Top of arc", arc, 0, money),
    arcSpot("Far deep", Math.PI / 8, bonus, deep),
    arcSpot("Far wing", Math.PI / 4, arc, ordinary),
    spot("Far corner", 1, corner, ordinary, 0.45),
  ];
}

type Spot = ReturnType<typeof shootingSpots>[number];
type Phase =
  "idle" | "ready" | "countdown" | "shooting" | "settling" | "result";

function inside(spot: Spot, x: number, z: number) {
  return Math.hypot(x - spot.x, z - spot.z) <= spot.radius;
}

/** One local run. Times are input deadlines in monotonic milliseconds. */
export class ThreePointChallenge {
  phase: Phase = "idle";
  spots: Spot[] = [];
  end: Hoop["end"] = -1;
  index = 0;
  attempts = 0;
  points = 0;
  seconds = ROUND_SECONDS;
  onSpot = false;
  waitingForBall = false;
  private start = 0;
  private now = 0;
  private refill = 0;
  private hideAt = 0;
  private readonly pending = new Map<
    string,
    { spot: Spot; value: number; until: number }
  >();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  get active() {
    return this.phase !== "idle" && this.phase !== "result";
  }

  get current() {
    return this.spots[this.index];
  }

  get canRefill() {
    return this.phase === "shooting" && this.now >= this.refill;
  }

  begin(hoop: Hoop) {
    this.spots = shootingSpots(hoop);
    this.end = hoop.end;
    this.index = this.attempts = this.points = this.refill = 0;
    this.onSpot = this.waitingForBall = false;
    this.seconds = ROUND_SECONDS;
    this.phase = "ready";
    this.pending.clear();
    this.changed();
  }

  cancel() {
    this.phase = "idle";
    this.pending.clear();
    this.changed();
  }

  advance(now: number, { x, z }: { x: number; z: number }) {
    if (this.phase === "idle") return;
    this.now = now;
    if (
      Math.abs(x - COURT.x) > COURT.halfLength ||
      Math.abs(z - COURT.z) > COURT.halfWidth ||
      (this.phase === "result" && now >= this.hideAt)
    ) {
      this.cancel();
      return;
    }
    if (this.phase === "result") return;
    const { phase, seconds, onSpot } = this;
    this.onSpot = !!this.current && inside(this.current, x, z);
    if (this.phase === "ready" && this.onSpot) {
      this.start = now + 3000;
      this.phase = "countdown";
    }
    if (this.phase === "countdown") {
      this.seconds = Math.ceil((this.start - now) / 1000);
      if (now >= this.start) this.phase = "shooting";
    }
    if (this.phase === "shooting") {
      const remaining = this.start + ROUND_SECONDS * 1000 - now;
      this.seconds = Math.max(0, Math.ceil(remaining / 1000));
      if (remaining <= 0) this.phase = "settling";
    }
    for (const [id, shot] of this.pending) {
      if (now >= shot.until) this.pending.delete(id);
    }
    if (this.phase === "settling" && !this.pending.size) {
      this.phase = "result";
      this.hideAt = now + 12000;
    }
    if (
      phase !== this.phase ||
      seconds !== this.seconds ||
      onSpot !== this.onSpot
    )
      this.changed();
  }

  setWaiting(waiting: boolean) {
    if (waiting === this.waitingForBall) return;
    this.waitingForBall = waiting;
    this.changed();
  }

  // Save the actual spot before advancing. A made shot may arrive several
  // releases later, even after the buzzer or the last rack.
  release(id: string, [x, z]: [number, number]) {
    const spot = this.current;
    if (this.phase !== "shooting") return false;
    this.refill = this.now + REFILL_MS;
    if (!inside(spot, x, z)) return false;
    const value = spot.values[spot.attempts++];
    this.pending.set(id, { spot, value, until: this.now + FLIGHT_MS });
    this.attempts++;
    if (spot.attempts === spot.values.length) {
      this.index++;
      this.onSpot = false;
      if (!this.current) this.phase = "settling";
    }
    this.changed();
    return true;
  }

  made(id: string, end: number) {
    const shot = this.pending.get(id);
    if (!shot || end !== this.end) return;
    this.pending.delete(id);
    shot.spot.makes++;
    shot.spot.points += shot.value;
    this.points += shot.value;
    this.changed();
  }

  inFlight(id: string) {
    return this.pending.has(id);
  }
}

export const ChallengeContext = createContext<ThreePointChallenge | null>(null);
