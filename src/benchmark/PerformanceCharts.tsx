import { useState } from "react";
import { labels } from "./route";
import type { report } from "./report";
import type { runUncapped } from "./uncapped";

type Run = ReturnType<typeof report> & {
  mode: "display" | "offscreen";
  uncapped?: Awaited<ReturnType<typeof runUncapped>>;
};

const number = (index: number) => String(index + 1).padStart(2, "0");
const ms = (value: number) => `${value.toFixed(2)} ms`;

// Keep the largest spike in each group, even when thousands of frames
// share the plot. Never average across a scene change.
function Trace({
  times,
  group,
  limit,
}: {
  times: number[];
  group: number;
  limit: number;
}) {
  const y = (value: number) => (limit - Math.min(value, limit)).toFixed(3);
  let mean = "";
  let peaks = "";
  let clipped = "";
  for (let i = 0; i < times.length; i += group) {
    const batch = times.slice(i, i + group);
    const average = batch.reduce((sum, t) => sum + t, 0) / batch.length;
    const peak = Math.max(...batch);
    const x = i + batch.length / 2;
    mean += `${i ? "L" : "M"}${x} ${y(average)}`;
    peaks += `M${x} ${y(average)}V${y(peak)}`;
    // If even the average is off-scale, the peak line has zero length.
    if (peak > limit) clipped += `M${x} 0v${limit * 0.04}`;
  }
  return (
    <svg
      viewBox={`0 0 ${times.length} ${limit}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="peaks" d={peaks} />
      <path className="mean" d={mean} />
      {clipped && <path className="clipped" d={clipped} />}
    </svg>
  );
}

function Timeline({ result }: { result: Run }) {
  const { segments, samples, budgetMs, uncapped } = result;
  const [scene, setScene] = useState(-1);
  const [metric, setMetric] = useState("frame");
  const cpu = metric === "submit" ? uncapped : undefined;
  const selected = segments[scene];
  const stats = selected ?? result.total;
  const times = cpu
    ? cpu.samples.map((s) => s.submitMs)
    : samples.map((s) => s.frameMs);
  const { p99, max } = cpu
    ? (cpu.segments[scene] ?? cpu.total).submitMs
    : stats.frameMs;
  // A single stall shouldn't flatten the rest of the trace. Always show
  // the actual maximum and its location, even if it's above the scale.
  const steps = Math.max(2, Math.ceil((p99 * 1.1) / budgetMs));
  const limit = steps * budgetMs;
  const group = Math.max(2, Math.ceil(stats.frames / 800));
  const worst = times.findIndex(
    (t, i) => t === max && (!selected || samples[i].shot === selected.shot),
  );
  const title = cpu
    ? "CPU submit time"
    : result.mode === "display"
      ? "Frame delivery"
      : "Serialized frame latency";
  return (
    <figure>
      <figcaption>
        <strong>{title}</strong>
        <span className="legend">
          <span className="mean">Mean</span>
          <span className="peaks">Peak</span>
          <span>{ms(budgetMs)} budget</span>
        </span>
        {result.mode === "display" && (
          <div className="filters">
            <select
              aria-label="Timing metric"
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
            >
              <option value="frame">Delivery</option>
              <option value="submit">Uncapped CPU</option>
            </select>
            <select
              aria-label="Zoom to scene"
              value={scene}
              onChange={(e) => setScene(Number(e.target.value))}
            >
              <option value={-1}>All scenes</option>
              {segments.map(({ shot }, i) => (
                <option key={shot} value={i}>
                  {number(i)} · {labels[shot]}
                </option>
              ))}
            </select>
          </div>
        )}
      </figcaption>
      <div
        className="plot"
        role="img"
        aria-label={`${title} in milliseconds by scene. Peak ${ms(max)} in ${labels[samples[worst].shot]}.`}
      >
        {(steps > 8 ? [1, steps] : [0, 1, steps]).map((tick) => (
          <span
            className={tick === 1 ? "budget" : "gridline"}
            key={tick}
            style={{ bottom: `${(100 * tick) / steps}%` }}
          >
            <span>{(tick * budgetMs).toFixed(2)}</span>
          </span>
        ))}
        {segments.map(({ shot, frames, frameMs }, i) => {
          if (selected && scene !== i) return null;
          const start = samples.findIndex((s) => s.shot === shot);
          const peak = cpu ? cpu.segments[i].submitMs.max : frameMs.max;
          return (
            <div
              key={shot}
              className="band"
              style={{ flex: frames }}
              title={`${labels[shot]} · Frames ${start + 1}–${start + frames} · Peak ${ms(peak)}`}
            >
              <Trace
                times={times.slice(start, start + frames)}
                group={group}
                limit={limit}
              />
              <span>
                {selected ? `${number(i)} · ${labels[shot]}` : number(i)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="caption">
        <span>
          Peak <b>{ms(max)}</b> · {labels[samples[worst].shot]} · Frame{" "}
          {worst + 1}
        </span>
        <span>
          Groups of {group} frames
          {max > limit && ` · Red marks peaks above ${ms(limit)}`}
        </span>
      </div>
    </figure>
  );
}

function Bar({
  value,
  max,
  target,
  fps = false,
}: {
  value: number;
  max: number;
  target: number;
  fps?: boolean;
}) {
  const missed = fps ? value < target : value > target;
  return (
    <td>
      <div className="reading">
        <span className="track" aria-hidden="true">
          <span
            className={missed ? "behind" : "ahead"}
            style={{ width: `${(100 * value) / max}%` }}
          />
          <i style={{ left: `${(100 * target) / max}%` }} />
        </span>
        {value.toFixed(fps ? 1 : 2)}
      </div>
    </td>
  );
}

export function PerformanceCharts({ result }: { result: Run }) {
  const { total, segments, budgetMs, uncapped } = result;
  const target = Math.round(1000 / budgetMs);
  const speed = uncapped ?? result;
  const maxMs = Math.max(budgetMs * 1.1, ...segments.map((s) => s.frameMs.p95));
  const maxFps = Math.max(target * 1.1, ...speed.segments.map((s) => s.fps));
  const met = speed.segments.filter((s) => s.fps >= target).length;
  const display = result.mode === "display";
  return (
    <div className="benchmark-charts">
      <dl>
        <div>
          <dt>{display ? "Display FPS" : "Serialized FPS"}</dt>
          <dd>
            {total.fps.toFixed(1)}
            <small>{ms(total.frameMs.p50)} median</small>
          </dd>
        </div>
        {uncapped && (
          <div>
            <dt>Uncapped FPS</dt>
            <dd>
              {uncapped.total.fps.toFixed(1)}
              <small>
                {ms(Math.abs(uncapped.total.headroomMs))}{" "}
                {uncapped.total.headroomMs >= 0 ? "spare" : "over budget"} on
                average
              </small>
            </dd>
          </div>
        )}
        <div>
          <dt>Frame time p99</dt>
          <dd>
            {ms(total.frameMs.p99)}
            <small>{ms(total.frameMs.p95)} at p95</small>
          </dd>
        </div>
        <div>
          <dt>Long frames</dt>
          <dd>
            {total.longFrames.toLocaleString("en-US")}
            <small>
              {((100 * total.longFrames) / total.frames).toFixed(1)}% over{" "}
              {Number(result.longFrameMs.toFixed(2))} ms
            </small>
          </dd>
        </div>
      </dl>
      <Timeline result={result} />
      <figure>
        <figcaption>
          <strong>Scene comparison</strong>
          <span>
            {met} of {segments.length} scenes averaged at least {target} FPS{" "}
            {uncapped ? "uncapped" : "with GPU synchronization"}.
          </span>
        </figcaption>
        <table aria-label="Performance by scene">
          <thead>
            <tr>
              <th scope="col">Scene</th>
              <th scope="col">{display ? "Delivery" : "Latency"} p95 (ms) ↓</th>
              <th scope="col">{uncapped ? "Uncapped" : "Serialized"} FPS ↑</th>
            </tr>
          </thead>
          <tbody>
            {segments.map(({ shot, frameMs }, i) => (
              <tr key={shot}>
                <th scope="row">
                  <span>{number(i)}</span>
                  {labels[shot]}
                </th>
                <Bar value={frameMs.p95} max={maxMs} target={budgetMs} />
                <Bar
                  value={speed.segments[i].fps}
                  max={maxFps}
                  target={target}
                  fps
                />
              </tr>
            ))}
          </tbody>
        </table>
        <div className="caption">
          <span>
            White ticks mark {ms(budgetMs)} and {target} FPS. Orange bars miss
            the target.
          </span>
          <span>
            {display
              ? "Delivery includes display refresh."
              : "Serialized timing waits for the GPU after each frame."}
          </span>
        </div>
      </figure>
      <p className="definition">
        <strong>CPU submit p95</strong> means the CPU finished simulation and
        submitted rendering commands in {ms(speed.total.submitMs.p95)} or less
        for 95% of {uncapped ? "uncapped" : "serialized"} frames. This includes
        driver calls. The GPU can still be working when submission ends.
      </p>
    </div>
  );
}
