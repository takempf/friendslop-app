import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { PerformanceCharts } from "@/benchmark/PerformanceCharts";

type OffscreenReport = ComponentProps<typeof PerformanceCharts>["result"] & {
  mode: "offscreen";
  sceneHeight?: number;
  width: number;
  height: number;
  device: string;
};

export function chartReport(result: OffscreenReport) {
  const css = readFileSync("src/benchmark/PerformanceCharts.css", "utf8");
  const body = renderToStaticMarkup(
    <main>
      <h1>Summit benchmark</h1>
      <p>
        {result.sceneHeight ?? result.height}p scene · {result.width} ×{" "}
        {result.height} output · {result.total.frames} frames per pass ·{" "}
        {Math.round(1000 / result.budgetMs)} FPS target · {result.device}
      </p>
      <PerformanceCharts result={result} />
    </main>,
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Summit benchmark · ${result.recordedAt}</title>
<style>
body { background: #111110; color: #efeee8; font: 14px system-ui, sans-serif; margin: 0 }
main { max-width: 64rem; margin: auto; padding: 1.25rem }
h1 { margin: 0 }
p { color: #a8a7a0; line-height: 1.5 }
${css}
</style></head><body>${body}</body></html>`;
}
