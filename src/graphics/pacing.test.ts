import { expect, it } from "vitest";
import { FramePacer } from "./pacing";

it("paces 15, 30 and 60 FPS on 60, 120 and 144 Hz displays without drift or catch-up bursts", () => {
  for (const display of [60, 120, 144])
    for (const limit of [15, 30, 60]) {
      const pacer = new FramePacer();
      let frames = 0;
      for (let n = 0; n < display * 10; n++)
        if (pacer.due((n * 1000) / display, limit)) frames++;
      expect(frames).toBe(limit * 10);
      expect(pacer.due(30000, limit)).toBe(true);
      expect(pacer.due(30001, limit)).toBe(false);
      expect(pacer.due(30002, 0)).toBe(true);
    }
});
