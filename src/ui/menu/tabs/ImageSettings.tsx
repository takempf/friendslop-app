import {
  CLOUD_PRESETS,
  CLOUD_HEIGHTS,
  SHADOW_SIZES,
  type GraphicsSettings,
} from "@/engine/rendering/settings";
import { gameConfig, updateConfig } from "@/config";
import { SCENE_HEIGHTS } from "@/constants/render";
import { useRenderResolution } from "@/engine/rendering/useRenderResolution";
import { SettingDetails, SettingsGroup } from "@/ui/menu/SettingDetails";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

import { Picker, Preset, Toggle, Slider } from "./GraphicsControls";
const qualityLevels = [
  { value: "off", label: "Off" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
] as const;
export function World({ height }: { height: number }) {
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
        Controls rain, snow, dust, sparks, smoke and splinters. Physical debris
        and hit feedback stay active.
      </span>
      <Toggle
        name="stormLightning"
        label="Storm lightning"
        hint="Occasionally light up distant clouds during storms."
      />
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

export function ImageQuality() {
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

export function Retro({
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
