// Deadlines stay aligned to the requested cadence even when the display rate
// isn't a multiple of the limit. Don't play catch-up after a long pause.
export class FramePacer {
  private next = 0;
  private limit = 0;
  due(now: number, limit: number) {
    if (limit !== this.limit) {
      this.limit = limit;
      this.next = now;
    }
    if (!limit) return true;
    if (now + 0.5 < this.next) return false;
    const period = 1000 / limit;
    this.next = (now - this.next >= period ? now : this.next) + period;
    return true;
  }
}

export function effectiveTarget(
  requested: number,
  limit: number,
  display: number,
) {
  return Math.min(requested || display, limit || Infinity, display);
}

// Use the faster intervals so a missed refresh does not halve the estimate.
export function estimateRefreshRate(intervals: number[]) {
  intervals.sort((a, b) => a - b);
  const fast = intervals[Math.floor(intervals.length / 10)];
  return Math.max(30, Math.min(360, Math.round(1000 / fast)));
}

// Sample sustained delivery rather than reacting to single missed refreshes.
// A failed downshift is often a CPU bottleneck. Restore detail and wait before
// trying again, instead of chasing it down to the minimum resolution.
export class AdaptiveResolution {
  private elapsed = 0;
  private frames = 0;
  private longest = 0;
  private stable = 0;
  private cooldown = 750;
  private previous?: { height: number; ms: number };
  reset() {
    this.elapsed = this.frames = this.longest = this.stable = 0;
    this.cooldown = 750;
    this.previous = undefined;
  }
  sample(ms: number, height: number, min: number, max: number, fps: number) {
    if (ms <= 0 || ms > 250) {
      this.reset();
      return height;
    }
    if (this.cooldown > 0) {
      this.cooldown -= ms;
      return height;
    }
    this.elapsed += ms;
    this.frames++;
    this.longest = Math.max(this.longest, ms);
    if (this.elapsed < 1000 || this.frames < 4) return height;
    const mean = (this.elapsed - this.longest) / (this.frames - 1);
    this.elapsed = this.longest = this.frames = 0;
    const budget = 1000 / fps;
    const previous = this.previous;
    this.previous = undefined;
    if (mean > budget * 1.1) {
      this.stable = 0;
      if (previous && mean > previous.ms * 0.96) {
        this.cooldown = 8000;
        return previous.height;
      }
      if (height > min) {
        this.previous = { height, ms: mean };
        this.cooldown = 400;
        return Math.max(min, Math.floor((height * 0.86) / 8) * 8);
      }
    } else if (mean <= budget * 1.035 && height < max) {
      if (++this.stable >= 5) {
        this.stable = 0;
        this.cooldown = 400;
        return Math.min(max, Math.ceil((height * 1.08) / 8) * 8);
      }
    } else this.stable = 0;
    return height;
  }
}
