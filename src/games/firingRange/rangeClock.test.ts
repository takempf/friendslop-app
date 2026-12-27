import { afterEach, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import * as Y from "yjs";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { RANGE, TARGETS } from "@/constants/range";
import { SWING } from "@/gameplay/equipment/revolver";
import { RangeSession } from "./RangeSession";

afterEach(() => vi.restoreAllMocks());

// Sleep and clock corrections move Date.now away from the monotonic timer
// that stamps every simulation step. Drawing must follow the simulation.
it.each([-20, 0.6, 20, 3600])(
  "draws reloads and target damage on the simulation clock with the wall clock %s s off",
  (skew) => {
    const ms = 5000;
    vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(1.7e12);
    vi.spyOn(performance, "now").mockReturnValue(ms);
    vi.spyOn(Date, "now").mockReturnValue(1.7e12 + ms + skew * 1000);
    const step = (1.7e12 + ms) / 1000;
    const bay = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 2);
    const range = new RangeSession();
    range.attach(new SharedWorld(new Y.Doc()), 1, "Player");
    range.update(step, bay, "kestrel");

    // A reload phase that began on this step has only just started on screen.
    expect(range.now() - range.stepTime).toBeGreaterThanOrEqual(0);
    expect(range.now() - range.stepTime).toBeLessThan(SWING.seat / 10);

    const shoot = (x: number) =>
      range.shoot(
        bay.clone().add(new Vector3(x, 0, 0)),
        new Vector3(0, 0, -1),
        100,
        step,
        "kestrel",
      );
    shoot(0.5);
    expect(range.target(0, range.now()).damage).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) shoot(0);
    expect(range.target(0, range.now()).visible).toBe(false);

    // A challenge started on this step still has targets when it begins.
    expect(range.start("kestrel", 0)).toBe(true);
    const wait = range.run!.start - step;
    expect(range.target(0, range.now() + wait + 0.1).visible).toBe(true);
  },
);
