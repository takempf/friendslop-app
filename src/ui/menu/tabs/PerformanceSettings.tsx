import {
  matchingPreset,
  QUALITY_PRESETS,
  sameGraphics,
  type GraphicsSettings,
} from "@/engine/rendering/settings";
import { downloadJson } from "@/utils/downloadJson";
import { useLastRun } from "@/benchmark/lastRun";
import { currentBenchmarkLink } from "@/benchmark/graphics";
import type { resolveResolution } from "@/engine/rendering/useRenderResolution";
import { benchmarkHeight, longFrameMs } from "@/benchmark/route";
import { gameConfig, updateConfig, updateGraphics } from "@/config";
import type { TimingCapture } from "@/app/Diagnostics";
import { Button, Eyebrow } from "tk-design-system";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import styles from "@/ui/menu/Settings.module.css";

// Make a conservative, one-step suggestion only for the setup that was
// measured. A faster render rate alone cannot guarantee a higher tier.
function Recommendation({
  settings,
  throughput,
  target,
}: {
  settings?: GraphicsSettings;
  throughput: number;
  target: number;
}) {
  if (!settings || !target || !sameGraphics(settings, gameConfig)) return null;
  if (throughput >= target * 0.95)
    return (
      <span className={styles.hint}>
        Average frame rate reached the {target} FPS target or came within 5%.
      </span>
    );
  const current = matchingPreset(QUALITY_PRESETS, settings);
  const next =
    current === "Ultra"
      ? "High"
      : current === "High"
        ? "Balanced"
        : current === "Balanced"
          ? "Performance"
          : current === "Performance"
            ? "Battery"
            : undefined;
  return (
    <div className={styles.paramRow}>
      <span className={styles.hint}>
        Average frame rate was below the {target} FPS target.{" "}
        {next
          ? `Try ${next} and test again.${next === "Battery" ? " Battery limits play to 30 FPS." : ""}`
          : current === "Battery"
            ? "Try a lower maximum resolution."
            : "Try lowering shadows or cloud quality."}
      </span>
      {next && (
        <Button size="sm" onClick={() => updateGraphics(QUALITY_PRESETS[next])}>
          Apply {next}
        </Button>
      )}
    </div>
  );
}

export function BenchmarkControl({
  resolution,
}: {
  resolution: ReturnType<typeof resolveResolution>;
}) {
  const last = useLastRun();
  const { sceneHeight, outputWidth, outputHeight } = resolution;
  return (
    <div className={styles.paramRow}>
      <div className={styles.deviceRow}>
        <Eyebrow as="h3">Benchmark</Eyebrow>
        <Button
          size="sm"
          nativeButton={false}
          render={
            <a
              href={currentBenchmarkLink(gameConfig, resolution)}
              target="_blank"
              rel="noopener"
            />
          }
        >
          Run with current settings
        </Button>
      </div>
      <span className={styles.hint}>
        {matchingPreset(QUALITY_PRESETS, gameConfig)} · {sceneHeight}p scene ·{" "}
        {outputWidth} × {outputHeight} output · {gameConfig.fov}° FOV
      </span>
      <span className={styles.hint}>
        Both passes hold this resolution. Frame delivery uses your frame limit.
        The second pass runs uncapped. Keep the new tab visible.
      </span>
      <Button
        size="sm"
        nativeButton={false}
        render={<a href="?benchmark=menu" target="_blank" rel="noopener" />}
      >
        Run standard {benchmarkHeight}p benchmark
      </Button>
      <span className={styles.hint}>
        Uses saved graphics options at {benchmarkHeight}p with a 120 FPS target
        and no frame limit.
      </span>
      {last && (
        <output className={styles.paramRow} aria-label="Last benchmark">
          <span className={styles.hint}>
            Last run · {last.sceneHeight && `${last.sceneHeight}p · `}
            {new Date(last.recordedAt).toLocaleString()}
          </span>
          {last.uncappedFps !== undefined && (
            <strong>
              Uncapped · {last.uncappedFps.toFixed(1)} FPS ·{" "}
              {(1000 / last.uncappedFps).toFixed(2)} ms average
            </strong>
          )}
          <span>
            Delivery · {last.fps.toFixed(1)} FPS · p95 {last.p95.toFixed(2)} ms
            · p99 {last.p99.toFixed(2)} ms
          </span>
          <span className={styles.hint}>
            {last.longFrames} of {last.frames} frames over{" "}
            {Number((last.longFrameMs ?? longFrameMs).toFixed(2))} ms
          </span>
        </output>
      )}
      {last?.sceneHeight === sceneHeight &&
        (!last.width || last.width === outputWidth) &&
        last.height === outputHeight &&
        last.uncappedFps && (
          <Recommendation
            settings={last.settings}
            throughput={last.uncappedFps}
            target={Math.min(
              gameConfig.targetFps,
              gameConfig.frameLimit || Infinity,
            )}
          />
        )}
    </div>
  );
}

export function TimingControl({ capture }: { capture?: TimingCapture }) {
  const stats = capture?.summary;
  return (
    <div className={styles.paramRow}>
      <SettingSwitch
        aria-label="Performance summary"
        checked={gameConfig.diagnostics}
        onCheckedChange={(next) => updateConfig("diagnostics", next)}
      >
        <span className={styles.toggleLabelGroup}>
          <span className={styles.toggleLabel}>Performance summary</span>
          <span className={styles.hint}>
            Frame pacing, input delivery, camera motion and network traffic
          </span>
        </span>
      </SettingSwitch>
      {gameConfig.diagnostics && (
        <span className={styles.hint}>
          Play to record up to 1,800 frames locally. Open the menu to save them
          before playing again.
        </span>
      )}
      {capture && stats?.frameMs && (
        <div className={styles.paramRow}>
          <div className={styles.deviceRow}>
            <Eyebrow as="h3">
              Last capture · {(stats.durationMs / 1000).toFixed(1)} s
            </Eyebrow>
            <Button
              type="button"
              size="sm"
              onClick={() =>
                downloadJson(
                  `summit-timing-${capture.browser.replace("/", "-")}.json`,
                  capture,
                )
              }
            >
              Save timing JSON
            </Button>
          </div>
          <span className={styles.hint}>
            {stats.fps.toFixed(1)} FPS · p95 {stats.frameMs.p95.toFixed(2)} ms ·
            p99 {stats.frameMs.p99.toFixed(2)} ms
          </span>
          <span className={styles.hint}>
            {stats.longFrames} of {stats.frames} frames over {stats.longFrameMs}{" "}
            ms
          </span>
          {stats.durationMs >= 5000 && (
            <Recommendation
              settings={capture.graphics}
              throughput={stats.fps}
              target={capture.frameTarget}
            />
          )}
          {stats.betweenTickFrames > 0 && (
            <span className={styles.hint}>
              Camera frozen between ticks · {stats.frozenBetweenTicks} of{" "}
              {stats.betweenTickFrames} moving frames
            </span>
          )}
          {stats.newestMouseMs && (
            <span className={styles.hint}>
              {stats.mouseEvents} mouse events · newest event to sample p95{" "}
              {stats.newestMouseMs.p95.toFixed(2)} ms
            </span>
          )}
        </div>
      )}
    </div>
  );
}
