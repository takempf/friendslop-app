import { useEffect, useState } from "react";
import { audioManager } from "@/audio/AudioManager";
import {
  matchingPreset,
  QUALITY_PRESETS,
  GRAPHICS_DEFAULTS,
  CLOUD_PRESETS,
  STYLES,
  CLOUD_HEIGHTS,
  FPS_OPTIONS,
  SHADOW_SIZES,
  type GraphicsSettings,
} from "@/graphics/settings";
import { downloadJson } from "@/utils/downloadJson";
import { useLastRun } from "@/benchmark/lastRun";
import { benchmarkHeight, longFrameMs } from "@/benchmark/route";
import { gameConfig, updateConfig, updateGraphics } from "@/config";
import { MENU_FPS, SCENE_HEIGHTS } from "@/constants/render";
import { useRenderResolution } from "@/hooks/useRenderResolution";
import type { TimingCapture } from "@/components/Game/Diagnostics";
import {
  Accordion,
  Button,
  Eyebrow,
  Field,
  Select,
  type Option,
} from "tk-design-system";
import { SettingDetails, SettingsGroup } from "../SettingDetails";
import { SettingSwitch } from "../SettingSwitch";
import { SettingSlider } from "../SettingSlider";
import styles from "../Settings.module.css";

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
  if (
    !settings ||
    !target ||
    (Object.keys(GRAPHICS_DEFAULTS) as (keyof GraphicsSettings)[]).some(
      (key) => settings[key] !== gameConfig[key],
    )
  )
    return null;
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

function BenchmarkControl({
  sceneHeight,
  outputHeight,
}: {
  sceneHeight: number;
  outputHeight: number;
}) {
  const last = useLastRun();
  return (
    <div className={styles.paramRow}>
      <div className={styles.deviceRow}>
        <Eyebrow as="h3">Benchmark · {benchmarkHeight}p</Eyebrow>
        <Button
          size="sm"
          nativeButton={false}
          render={<a href="?benchmark=menu" target="_blank" rel="noopener" />}
        >
          Run benchmark
        </Button>
      </div>
      <span className={styles.hint}>
        Compare the standard 1440p run with your current resolution. Both replay
        the same scenes at a fixed resolution without a frame limit. Keep the
        new tab visible.
      </span>
      <Button
        size="sm"
        nativeButton={false}
        render={
          <a
            href={`?benchmark=menu&scene=${sceneHeight}&output=${outputHeight}`}
            target="_blank"
            rel="noopener"
          />
        }
      >
        Test current settings
      </Button>
      <span className={styles.hint}>
        {sceneHeight}p scene · {outputHeight}p output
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
            {last.longFrames} of {last.frames} frames over {longFrameMs} ms
          </span>
        </output>
      )}
      {last?.sceneHeight === sceneHeight &&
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

function TimingControl({ capture }: { capture?: TimingCapture }) {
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

function Picker<T extends number | string>({
  label,
  items,
  value,
  onChange,
  disabled,
}: {
  label: string;
  items: readonly Option<T>[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Select
        aria-label={label}
        disabled={disabled}
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next !== null && next !== value) {
            onChange(next);
            audioManager.playMenu();
          }
        }}
      />
    </Field.Root>
  );
}

function Preset({
  label,
  presets,
}: {
  label: string;
  presets: Record<string, Partial<GraphicsSettings>>;
}) {
  const current = matchingPreset(presets, gameConfig);
  const items: Option<string>[] = Object.keys(presets).map((value) => ({
    value,
    label: value,
  }));
  if (current === "Custom")
    items.push({ value: "Custom", label: "Custom", disabled: true });
  return (
    <Picker
      label={label}
      value={current}
      items={items}
      onChange={(name) => {
        if (presets[name]) updateGraphics(presets[name]);
      }}
    />
  );
}

type KeysOfType<T> = {
  [K in keyof GraphicsSettings]: GraphicsSettings[K] extends T ? K : never;
}[keyof GraphicsSettings];
function Toggle({
  name,
  label,
  hint,
}: {
  name: KeysOfType<boolean>;
  label: string;
  hint?: string;
}) {
  return (
    <SettingSwitch
      checked={gameConfig[name]}
      aria-label={label}
      onCheckedChange={(checked) => updateConfig(name, checked)}
    >
      <span className={styles.toggleLabelGroup}>
        <span className={styles.toggleLabel}>{label}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </span>
    </SettingSwitch>
  );
}
function Slider({
  name,
  label,
  min = 0,
  max = 1,
  step = 0.05,
  unit = "%",
}: {
  name: KeysOfType<number>;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  const value = gameConfig[name];
  return (
    <SettingSlider
      label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(n) => updateConfig(name, n)}
      readout={unit === "%" ? `${Math.round(value * 100)}%` : `${value}${unit}`}
    />
  );
}
function Fullscreen() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const supported =
    document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
  return (
    <div className={styles.paramRow}>
      <SettingSwitch
        aria-label="Fullscreen"
        checked={full}
        disabled={!supported}
        onCheckedChange={async (next) => {
          setError(false);
          try {
            if (next) await document.documentElement.requestFullscreen();
            else await document.exitFullscreen();
          } catch {
            setError(true);
          }
        }}
      >
        Fullscreen
      </SettingSwitch>
      {(!supported || error) && (
        <span className={styles.hint} role="status">
          {error
            ? "Fullscreen request declined."
            : "Fullscreen is unavailable in this browser."}
        </span>
      )}
    </div>
  );
}
function frameOptions(zero: string) {
  return FPS_OPTIONS.map((value) => ({
    value,
    label: value ? `${value} FPS` : zero,
  }));
}

function Display({
  resolution: r,
}: {
  resolution: ReturnType<typeof useRenderResolution>;
}) {
  const mode = gameConfig.resolutionMode;
  const auto = mode === "auto";
  const top = Math.max(1, r.heights.length - 1);
  const floors = SCENE_HEIGHTS.filter((h) => h <= r.maximum);
  const capped =
    gameConfig.frameLimit &&
    (!gameConfig.targetFps || gameConfig.frameLimit < gameConfig.targetFps);
  return (
    <SettingsGroup title="Display & resolution">
      <Picker
        label="Resolution mode"
        value={mode}
        items={
          [
            { value: "auto", label: "Auto · dynamic resolution" },
            { value: "native", label: "Native" },
            { value: "scale", label: "Manual · percentage" },
            { value: "fixed", label: "Fixed height" },
          ] as const
        }
        onChange={(next) => updateConfig("resolutionMode", next)}
      />
      {(auto || mode === "fixed") && (
        <SettingSlider
          label={auto ? "Maximum resolution" : "Scene resolution"}
          readout={
            gameConfig.sceneHeight === "native"
              ? "Native"
              : `${gameConfig.sceneHeight}p${gameConfig.sceneHeight > r.nativeHeight ? ` · using ${r.nativeHeight}p` : ""}`
          }
          min={0}
          max={top}
          step={1}
          disabled={r.heights.length === 1}
          value={
            r.maximum === r.nativeHeight
              ? top
              : r.heights.indexOf(gameConfig.sceneHeight)
          }
          onChange={(i) => updateConfig("sceneHeight", r.heights[i])}
        />
      )}
      {auto && (
        <>
          <SettingSlider
            label="Minimum resolution"
            readout={`${r.minimum}p`}
            min={0}
            max={Math.max(1, floors.length - 1)}
            step={1}
            disabled={floors.length <= 1}
            value={Math.max(0, floors.indexOf(gameConfig.minHeight))}
            onChange={(i) => updateConfig("minHeight", floors[i])}
          />
          <Picker
            label="Target FPS"
            value={gameConfig.targetFps}
            items={frameOptions("Display refresh rate")}
            onChange={(v) => updateConfig("targetFps", v)}
          />
          <span className={styles.hint}>
            Auto adjusts during play.{" "}
            {capped
              ? `The frame limit caps the target at ${gameConfig.frameLimit} FPS.`
              : "The target follows the display when its refresh rate is lower."}
          </span>
        </>
      )}
      {mode === "scale" && (
        <Slider
          label="Render scale"
          name="renderScale"
          min={25}
          max={100}
          step={5}
          unit=" %"
        />
      )}
      <Picker
        label="Frame rate limit"
        value={gameConfig.frameLimit}
        items={frameOptions("Uncapped")}
        onChange={(v) => updateConfig("frameLimit", v)}
      />
      <span className={styles.hint}>
        The game runs at up to {MENU_FPS} FPS while the menu is open.
      </span>
      <Slider
        name="fov"
        label="Vertical field of view"
        min={50}
        max={100}
        step={1}
        unit="°"
      />
      <Fullscreen />
      <Toggle
        name="reduceBackground"
        label="Reduce background rendering"
        hint="Limit the game to 30 FPS during chat and 5 FPS in hidden tabs."
      />
    </SettingsGroup>
  );
}
const qualityLevels = [
  { value: "off", label: "Off" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
] as const;
function World({ height }: { height: number }) {
  return (
    <SettingsGroup title="World quality">
      <Picker
        label="Shadow map"
        value={gameConfig.shadowSize}
        items={SHADOW_SIZES.map((value) => ({
          value,
          label: value ? `${value} × ${value}` : "Off",
        }))}
        onChange={(v) => updateConfig("shadowSize", v)}
      />
      <Toggle
        name="ambientOcclusion"
        label="Ambient occlusion (AO)"
        hint="Soft contact shadows where surfaces meet."
      />
      <Picker
        label="Reflection quality"
        value={gameConfig.reflections}
        items={qualityLevels}
        onChange={(v) => updateConfig("reflections", v)}
      />
      <span className={styles.hint}>
        Low adds glass and water reflections. Medium adds floors. High includes
        floor markings and pane distortion.
      </span>
      <Picker
        label="Effects quality"
        value={gameConfig.effects}
        items={qualityLevels}
        onChange={(v) => updateConfig("effects", v)}
      />
      <span className={styles.hint}>
        Controls dust, sparks, smoke and splinters. Physical debris and hit
        feedback stay active.
      </span>
      <Picker
        label="Texture filtering"
        value={gameConfig.anisotropy}
        items={([1, 2, 4, 8, 16] as const).map((value) => ({
          value,
          label: value === 1 ? "Trilinear" : `Anisotropic · ${value}×`,
        }))}
        onChange={(v) => updateConfig("anisotropy", v)}
      />
      <Preset label="Cloud quality" presets={CLOUD_PRESETS} />
      {gameConfig.showClouds && (
        <SettingDetails title="Advanced clouds">
          <SettingSlider
            label="Cloud resolution"
            value={CLOUD_HEIGHTS.indexOf(gameConfig.cloudHeight)}
            readout={`${gameConfig.cloudHeight}p${height < gameConfig.cloudHeight ? ` · using ${height}p` : ""}`}
            min={0}
            max={CLOUD_HEIGHTS.length - 1}
            step={1}
            onChange={(i) => updateConfig("cloudHeight", CLOUD_HEIGHTS[i])}
          />
          <Slider
            name="cloudSteps"
            label="Ray steps"
            min={12}
            max={64}
            step={2}
            unit=""
          />
          <Slider
            name="cloudLightSteps"
            label="Shadow steps"
            min={1}
            max={8}
            step={1}
            unit=""
          />
          <Slider
            name="cloudDetail"
            label="Edge detail"
            min={1}
            max={5}
            step={1}
            unit=" octaves"
          />
          <span className={styles.hint}>
            Lower cloud resolution first to save GPU time. Add ray steps to
            soften banding and shadow steps for more depth.
          </span>
        </SettingDetails>
      )}
    </SettingsGroup>
  );
}

function ImageQuality() {
  return (
    <SettingsGroup title="Image quality">
      <Picker
        label="Anti-aliasing"
        value={gameConfig.antiAliasing}
        items={
          [
            { value: "off", label: "Off" },
            { value: "fxaa", label: "FXAA · fast" },
            { value: "msaa2", label: "MSAA 2×" },
            { value: "hybrid", label: "MSAA 2× + FXAA · hybrid" },
            { value: "msaa4", label: "MSAA 4× · quality" },
          ] as const
        }
        onChange={(v) => updateConfig("antiAliasing", v)}
      />
      <span className={styles.hint}>
        FXAA softens high-contrast edges. MSAA samples geometry edges and uses
        the closest supported count, falling back to FXAA.
      </span>
      <Picker
        label="Upscaling smoothing"
        value={gameConfig.smoothing}
        items={
          [
            { value: "nearest", label: "Nearest · pixelated" },
            { value: "linear", label: "Bilinear · fast" },
            { value: "bicubic", label: "Catmull-Rom · sharp" },
          ] as const
        }
        onChange={(v) => updateConfig("smoothing", v)}
      />
      <span className={styles.hint}>
        Applies when the scene is smaller than the output.
      </span>
      <Slider name="sharpness" label="Sharpness" />
      <Slider name="brightness" label="Brightness" min={0.5} max={1.5} />
      <Slider name="gamma" label="Gamma" min={0.7} max={1.5} unit="" />
    </SettingsGroup>
  );
}

function Retro({
  resolution: r,
}: {
  resolution: ReturnType<typeof useRenderResolution>;
}) {
  const sizes: GraphicsSettings["renderHeight"][] = [
    0,
    ...SCENE_HEIGHTS.filter((h) => h >= r.sceneHeight && h < r.nativeHeight),
  ];
  if (!sizes.includes(gameConfig.renderHeight))
    sizes.push(gameConfig.renderHeight);
  return (
    <SettingsGroup title="Retro effects">
      <Toggle
        name="ditherEnabled"
        label="Dither"
        hint="Quantize to 15-bit color at scene resolution."
      />
      <Toggle
        name="crtEnabled"
        label="CRT filter"
        hint="Applies to the game world. Menus and HUD stay clear."
      />
      {gameConfig.crtEnabled && (
        <SettingDetails title="CRT settings">
          <Picker
            label="CRT mask style"
            value={gameConfig.crtMaskStyle}
            items={
              [
                { value: "slot", label: "Slot mask" },
                { value: "aperture", label: "Aperture grille" },
              ] as const
            }
            onChange={(v) => updateConfig("crtMaskStyle", v)}
          />
          <Slider name="crtMaskStrength" label="Mask strength" />
          <Slider name="crtScanlines" label="Scanline intensity" />
          <Slider
            name="crtPitch"
            label="Scanline spacing"
            min={2}
            max={8}
            step={1}
            unit=" px"
          />
          <Slider name="crtBloom" label="Phosphor glow" />
          <Slider name="crtRgbShift" label="RGB convergence" />
          <Slider name="crtVignette" label="Vignette" />
          <Toggle
            name="crtFlicker"
            label="Cathode flicker"
            hint="Subtle 60 Hz modulation. Leave off if sensitive to flicker."
          />
          <Picker
            label="CRT Output Resolution"
            value={gameConfig.renderHeight}
            items={sizes.map((value) => ({
              value,
              label: value ? `${value}p` : "Auto · match display",
            }))}
            onChange={(v) => updateConfig("renderHeight", v)}
          />
          <span className={styles.hint}>
            Output stays between the scene and display resolutions. Now{" "}
            {r.outputWidth} × {r.outputHeight}.
          </span>
        </SettingDetails>
      )}
    </SettingsGroup>
  );
}

export function GraphicsTab({
  capture,
  sceneHeight,
}: {
  capture?: TimingCapture;
  sceneHeight?: number;
}) {
  const r = useRenderResolution(sceneHeight);
  return (
    <>
      <div className={styles.section}>
        <Preset label="Quality preset" presets={QUALITY_PRESETS} />
        <div className={styles.paramRow}>
          <Preset label="Visual style" presets={STYLES} />
          <span className={styles.hint}>
            Clean keeps the original colors. Retro adds dithering. Classic adds
            dithering and CRT.
          </span>
        </div>
        <output aria-label="Current resolution" className={styles.hint}>
          {r.native ? "Native" : "Scene"} · {r.sceneWidth} × {r.sceneHeight} ·{" "}
          {Math.round((100 * r.sceneHeight) / r.nativeHeight)}%<br />
          Output · {r.outputWidth} × {r.outputHeight}
        </output>
      </div>
      <Accordion.Root
        multiple
        defaultValue={["Display & resolution"]}
        className={styles.graphicsGroups}
      >
        <Display resolution={r} />
        <World height={r.sceneHeight} />
        <ImageQuality />
        <Retro resolution={r} />
        <SettingsGroup title="Performance & diagnostics">
          <Toggle name="showFps" label="Show FPS" />
          <Toggle
            name="showPerf"
            label="Show advanced performance data"
            hint="GPU timers depend on browser support."
          />
          <TimingControl capture={capture} />
          <BenchmarkControl
            sceneHeight={r.sceneHeight}
            outputHeight={r.outputHeight}
          />
        </SettingsGroup>
      </Accordion.Root>
      <Button
        type="button"
        onClick={() => {
          updateGraphics(GRAPHICS_DEFAULTS);
          audioManager.playMenu();
        }}
      >
        Restore graphics defaults
      </Button>
    </>
  );
}
