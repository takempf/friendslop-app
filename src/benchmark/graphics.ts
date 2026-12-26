import {
  graphicsSnapshot,
  normalizeGraphics,
  sameGraphics,
  type GraphicsSettings,
} from "@/engine/rendering/settings";
import { resolveResolution } from "@/engine/rendering/useRenderResolution";

export interface BenchmarkGraphics {
  settings: GraphicsSettings;
  sceneHeight: number;
  width: number;
  height: number;
}

// Only graphics values cross tabs. A fragment keeps the snapshot out of
// requests and works even when the game's last settings write failed.
export function currentBenchmarkLink(
  config: GraphicsSettings,
  {
    sceneHeight,
    outputWidth: width,
    outputHeight: height,
  }: Pick<
    ReturnType<typeof resolveResolution>,
    "sceneHeight" | "outputWidth" | "outputHeight"
  >,
) {
  const snapshot = {
    settings: graphicsSnapshot(config),
    sceneHeight,
    width,
    height,
  };
  return (
    "?benchmark=current&from=menu#graphics=" +
    encodeURIComponent(JSON.stringify(snapshot))
  );
}

// Accept the menu snapshot, a benchmark report or a live timing capture.
// Never copy arbitrary JSON keys or unvalidated shader settings into gameConfig.
export function readBenchmarkGraphics(
  data: unknown,
  maxWidth = 8192,
  maxHeight = 8192,
): BenchmarkGraphics {
  const { graphics, settings, sceneHeight, width, height } = (data ??
    {}) as Partial<BenchmarkGraphics> & { graphics?: GraphicsSettings };
  const source = graphics ?? settings;
  if (!source || typeof source !== "object")
    throw Error("Missing benchmark graphics settings.");
  const checked = normalizeGraphics(source);
  if (!sameGraphics(source, checked))
    throw Error("Invalid or incomplete benchmark graphics settings.");
  if (
    !width ||
    !height ||
    !sceneHeight ||
    ![width, height, sceneHeight].every(Number.isSafeInteger) ||
    width < 1 ||
    sceneHeight < 1 ||
    height < sceneHeight ||
    width > maxWidth ||
    height > maxHeight
  )
    throw Error("Invalid benchmark resolution for this display.");
  return { settings: checked, sceneHeight, width, height };
}

export function currentBenchmark(config: GraphicsSettings) {
  const params = new URLSearchParams(window.location.search);
  const ratio = window.devicePixelRatio || 1;
  const maxWidth = Math.ceil(
    Math.max(window.innerWidth, window.screen.width) * ratio,
  );
  const maxHeight = Math.ceil(
    Math.max(window.innerHeight, window.screen.height) * ratio,
  );
  const scene = Number(params.get("scene"));
  const output = Number(params.get("output"));
  if (params.get("benchmark") === "current") {
    const data = new URLSearchParams(window.location.hash.slice(1)).get(
      "graphics",
    );
    if (data !== null)
      return readBenchmarkGraphics(JSON.parse(data), maxWidth, maxHeight);
    const r = resolveResolution(
      config,
      window.innerWidth,
      window.innerHeight,
      ratio,
    );
    return {
      settings: graphicsSnapshot(config),
      sceneHeight: r.sceneHeight,
      width: r.outputWidth,
      height: r.outputHeight,
    };
  }
  // Older menu links carried only the two heights.
  if (
    Number.isSafeInteger(scene) &&
    Number.isSafeInteger(output) &&
    scene > 0 &&
    output >= scene &&
    output <= maxHeight
  ) {
    return {
      settings: graphicsSnapshot(config),
      sceneHeight: scene,
      width: Math.max(
        1,
        Math.floor((window.innerWidth * output) / window.innerHeight),
      ),
      height: output,
    };
  }
}
