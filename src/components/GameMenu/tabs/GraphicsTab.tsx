import { FPS_OPTIONS } from "@/graphics/settings";
import { downloadJson } from "@/utils/downloadJson";
import { useLastRun } from "@/benchmark/lastRun";
import { benchmarkHeight, longFrameMs } from "@/benchmark/route";
import { gameConfig, updateConfig } from "@/config";
import { MAX_CLOUD_HEIGHT, MENU_FPS } from "@/constants/render";
import { useRenderResolution } from "@/hooks/useRenderResolution";
import type { TimingCapture } from "@/components/Game/Diagnostics";
import {
  Button,
  Eyebrow,
  Field,
  Select,
  type Option,
  Separator,
  Toggle,
  ToggleGroup,
} from "tk-design-system";
import { SettingSwitch } from "../SettingSwitch";
import { SettingSlider } from "../SettingSlider";
import styles from "../Settings.module.css";

type ToggleKey =
  | "reduceBackground"
  | "crtEnabled"
  | "ditherEnabled"
  | "crtSmoothing"
  | "showFps"
  | "showPerf";

const TOGGLES: { key: ToggleKey; label: string; sublabel?: string }[] = [
  { key: "crtEnabled", label: "CRT Filter" },
  {
    key: "ditherEnabled",
    label: "Dither",
    sublabel: "PS1 15-bit color dithering",
  },
  { key: "crtSmoothing", label: "Smoothing", sublabel: "CRT texture filter" },
  {
    key: "reduceBackground",
    label: "Reduce background rendering",
    sublabel: "Limit the game to 30 FPS during chat and 5 FPS in hidden tabs.",
  },
  { key: "showFps", label: "Show FPS" },
  {
    key: "showPerf",
    label: "Show Advanced Performance Data",
    sublabel:
      "GPU timers may show 0.000ms due to browser security restrictions",
  },
];

function BenchmarkControl() {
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
        Replays basketball, target practice and the physics lab twice to measure
        frame delivery and uncapped FPS. Keep the new tab visible at a fixed
        size.
      </span>
      {last && (
        <output className={styles.paramRow} aria-label="Last benchmark">
          <span className={styles.hint}>
            Last run · {new Date(last.recordedAt).toLocaleString()}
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
            {stats.longFrames} of {stats.frames} frames over {longFrameMs} ms
          </span>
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
          }
        }}
      />
    </Field.Root>
  );
}

function frameOptions(zero: string) {
  return FPS_OPTIONS.map((value) => ({
    value,
    label: value ? `${value} FPS` : zero,
  }));
}

export function GraphicsTab({ capture }: { capture?: TimingCapture }) {
  const { heights, native, sceneHeight, outputHeight, outputWidth } =
    useRenderResolution();
  const lastStep = Math.max(1, heights.length - 1);
  const cloudHeight = Math.min(
    MAX_CLOUD_HEIGHT,
    Math.round(sceneHeight * gameConfig.cloudResolution),
  );

  return (
    <>
      <div className={styles.section}>
        <Eyebrow as="h3">Quality</Eyebrow>
        <div className={styles.toggleRow}>
          {(["Battery", "Balanced", "Full"] as const).map((label, i) => (
            <Button
              key={label}
              size="sm"
              onClick={() => {
                updateConfig("sceneHeight", ([360, 480, 640] as const)[i]);
                updateConfig("shadowSize", [0, 1024, 2048][i]);
                updateConfig("ambientOcclusion", i !== 0);
                updateConfig("showClouds", i !== 0);
                updateConfig("cloudResolution", [0.25, 0.35, 0.5][i]);
                updateConfig("cloudSteps", [16, 24, 42][i]);
                updateConfig("renderHeight", [720, 960, 1280][i]);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <SettingSlider
          label="Scene resolution"
          readout={
            native
              ? `Native · ${outputWidth} × ${sceneHeight}`
              : `${sceneHeight}p`
          }
          min={0}
          max={lastStep}
          step={1}
          disabled={heights.length === 1}
          value={native ? lastStep : heights.indexOf(gameConfig.sceneHeight)}
          onChange={(i) => updateConfig("sceneHeight", heights[i])}
        />
        <SettingSlider
          label="Shadow map"
          readout={gameConfig.shadowSize || "Off"}
          min={0}
          max={2}
          step={1}
          value={[0, 1024, 2048].indexOf(gameConfig.shadowSize)}
          onChange={(i) => updateConfig("shadowSize", [0, 1024, 2048][i])}
        />
        <SettingSwitch
          checked={gameConfig.ambientOcclusion}
          onCheckedChange={(next) => updateConfig("ambientOcclusion", next)}
          aria-label="Ambient occlusion (AO)"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Ambient occlusion (AO)</span>
            <span className={styles.hint}>
              Adds soft shadows where surfaces meet
            </span>
          </span>
        </SettingSwitch>
        <BenchmarkControl />
        <Eyebrow as="h3">Display</Eyebrow>
        <Picker
          label="Frame rate limit"
          value={gameConfig.frameLimit}
          items={frameOptions("Uncapped")}
          onChange={(v) => updateConfig("frameLimit", v)}
        />
        <span className={styles.hint}>
          The game runs at up to {MENU_FPS} FPS while the menu is open.
        </span>
        <TimingControl capture={capture} />
        {TOGGLES.map(({ key, label, sublabel }) => (
          <SettingSwitch
            key={key}
            checked={Boolean(gameConfig[key])}
            onCheckedChange={(next) => updateConfig(key, next)}
            aria-label={label}
          >
            <span className={styles.toggleLabelGroup}>
              <span className={styles.toggleLabel}>{label}</span>
              {sublabel && <span className={styles.hint}>{sublabel}</span>}
            </span>
          </SettingSwitch>
        ))}
      </div>

      <Separator />

      <div className={styles.section}>
        <div className={styles.paramRow}>
          <Eyebrow as="h3">CRT mask style</Eyebrow>
          <ToggleGroup
            value={[gameConfig.crtMaskStyle]}
            disabled={!gameConfig.crtEnabled}
            aria-label="CRT mask style"
            onValueChange={([style]) => {
              if (style === "aperture" || style === "slot")
                updateConfig("crtMaskStyle", style);
            }}
          >
            <Toggle value="aperture">Aperture Grille</Toggle>
            <Toggle value="slot">Slot Mask</Toggle>
          </ToggleGroup>
          <span className={styles.hint}>
            Trinitron vertical stripes or classic staggered slot mask
          </span>
        </div>

        <div className={styles.paramRow}>
          <SettingSlider
            label="Scanline Intensity"
            readout={`${Math.round(gameConfig.crtScanlines * 100)}%`}
            value={gameConfig.crtScanlines}
            onChange={(v) => updateConfig("crtScanlines", v)}
            min={0}
            max={1}
            step={0.05}
            disabled={!gameConfig.crtEnabled}
          />
          <span className={styles.hint}>
            Depth of the horizontal electron beam gaps
          </span>
        </div>

        <div className={styles.paramRow}>
          <SettingSlider
            label="CRT Bloom / Glow"
            readout={`${Math.round(gameConfig.crtBloom * 100)}%`}
            value={gameConfig.crtBloom}
            onChange={(v) => updateConfig("crtBloom", v)}
            min={0}
            max={1}
            step={0.05}
            disabled={!gameConfig.crtEnabled}
          />
          <span className={styles.hint}>
            Emissive phosphor scatter and halation glow
          </span>
        </div>

        <div className={styles.paramRow}>
          <SettingSlider
            label="RGB Convergence"
            readout={`${Math.round(gameConfig.crtRgbShift * 100)}%`}
            value={gameConfig.crtRgbShift}
            onChange={(v) => updateConfig("crtRgbShift", v)}
            min={0}
            max={1}
            step={0.05}
            disabled={!gameConfig.crtEnabled}
          />
          <span className={styles.hint}>
            Electron gun beam misalignment and chromatic fringe
          </span>
        </div>

        <SettingSwitch
          checked={gameConfig.crtFlicker}
          disabled={!gameConfig.crtEnabled}
          onCheckedChange={(next) => updateConfig("crtFlicker", next)}
          aria-label="Cathode Flicker"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Cathode Flicker</span>
            <span className={styles.hint}>Subtle 60Hz beam scan refresh</span>
          </span>
        </SettingSwitch>

        {gameConfig.crtEnabled &&
          (native ? (
            <span className={styles.hint}>
              CRT output matches the native scene resolution.
            </span>
          ) : (
            <SettingSlider
              label="CRT Output Resolution"
              readout={`${outputWidth} × ${outputHeight}`}
              value={gameConfig.renderHeight}
              onChange={(v) => updateConfig("renderHeight", v)}
              min={640}
              max={2160}
              step={80}
            />
          ))}
      </div>

      <Separator />

      <div className={styles.section}>
        <SettingSwitch
          checked={gameConfig.showClouds}
          onCheckedChange={(next) => updateConfig("showClouds", next)}
          aria-label="Volumetric Clouds"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Volumetric Clouds</span>
            <span className={styles.hint}>Raymarched 3D sky simulation</span>
          </span>
        </SettingSwitch>

        <div className={styles.paramRow}>
          <SettingSlider
            label="Resolution"
            readout={`${Math.round(gameConfig.cloudResolution * 100)}% · ${cloudHeight}p`}
            value={gameConfig.cloudResolution}
            onChange={(v) => updateConfig("cloudResolution", v)}
            min={0.2}
            max={1}
            step={0.05}
            disabled={!gameConfig.showClouds}
          />
          <span className={styles.hint}>
            Biggest lever — cost scales with the square of this
          </span>
        </div>

        <div className={styles.paramRow}>
          <SettingSlider
            label="Ray Steps"
            readout={gameConfig.cloudSteps}
            value={gameConfig.cloudSteps}
            onChange={(v) => updateConfig("cloudSteps", v)}
            min={12}
            max={64}
            step={2}
            disabled={!gameConfig.showClouds}
          />
          <span className={styles.hint}>
            Samples through the cloud layer — low values band the edges
          </span>
        </div>

        <div className={styles.paramRow}>
          <SettingSlider
            label="Shadow Steps"
            readout={gameConfig.cloudLightSteps}
            value={gameConfig.cloudLightSteps}
            onChange={(v) => updateConfig("cloudLightSteps", v)}
            min={1}
            max={8}
            step={1}
            disabled={!gameConfig.showClouds}
          />
          <span className={styles.hint}>
            Self-shadowing depth — low values flatten the clouds out
          </span>
        </div>

        <div className={styles.paramRow}>
          <SettingSlider
            label="Detail"
            readout={`${gameConfig.cloudDetail} oct`}
            value={gameConfig.cloudDetail}
            onChange={(v) => updateConfig("cloudDetail", v)}
            min={1}
            max={5}
            step={1}
            disabled={!gameConfig.showClouds}
          />
          <span className={styles.hint}>
            Noise octaves eroding the silhouettes
          </span>
        </div>
      </div>
    </>
  );
}
