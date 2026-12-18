// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { report } from "@/benchmark/report";
import { scenes } from "@/benchmark/route";
import { chartReport } from "../../bench/charts";

it("charts a latency-only run and keeps a single stall visible at full scale", () => {
  const samples = scenes.flatMap((shot) =>
    Array.from({ length: 200 }, () => ({
      shot,
      frameMs: 8,
      submitMs: 2,
      gpuMs: null,
      draws: 1,
      triangles: 1,
    })),
  );
  samples[203].frameMs = 180;
  const html = chartReport({
    mode: "offscreen",
    width: 2560,
    height: 1440,
    device: "Test GPU",
    ...report(samples),
  });
  expect(html).toContain(".benchmark-charts {");
  expect(html).toContain("Serialized frame latency");
  expect(html).toContain("180.00 ms in Basketball");
  expect(html).toContain("Frame 204");
  expect(html).toContain("Red marks peaks above 16.67 ms");
  expect(html).toContain('class="clipped"');
  expect(html).toMatch(/class="peaks" d="[^"]*V0\.000/);
  expect(html).not.toMatch(/Uncapped|<select|NaN|Infinity/);
});
