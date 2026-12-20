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
