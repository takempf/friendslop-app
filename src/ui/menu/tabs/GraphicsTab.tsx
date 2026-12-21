import { audioManager } from "@/engine/audio/AudioManager";
import {
  QUALITY_PRESETS,
  GRAPHICS_DEFAULTS,
  STYLES,
} from "@/engine/rendering/settings";
import { updateGraphics } from "@/config";
import { useRenderResolution } from "@/engine/rendering/useRenderResolution";
import type { TimingCapture } from "@/app/Diagnostics";
import { Accordion, Button } from "tk-design-system";
import { SettingsGroup } from "@/ui/menu/SettingDetails";
import styles from "@/ui/menu/Settings.module.css";

import { Preset, Toggle } from "./GraphicsControls";
import { Display } from "./DisplaySettings";
import { World, ImageQuality, Retro } from "./ImageSettings";
import { TimingControl, BenchmarkControl } from "./PerformanceSettings";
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
