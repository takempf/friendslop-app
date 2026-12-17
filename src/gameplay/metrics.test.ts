import { expect, it } from "vitest";
import { Samples } from "./metrics";
it("uses the latest 600 finite values for display percentiles", () => {
  const s = new Samples();
  expect(s.percentiles()).toBe("—");
  s.add(9999);
  for (let i = 600; i >= 1; i--) s.add(i);
  s.add(NaN);
  expect(s.percentiles()).toBe("300.0 / 570.0 / 594.0");
});
