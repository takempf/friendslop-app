// The lobby, lazy scene and renderer share one join. Keep this module free of
// React and Three imports so measuring startup never pulls the scene forward.
const stages = [
  "audio",
  "engine",
  "models",
  "renderer",
  "physics",
  "frame",
] as const;
type Stage = (typeof stages)[number];
type Sound = "waiting" | "loading" | "decoding" | "ready" | "fallback";

function fileName(url: string) {
  return url.slice(url.lastIndexOf("/") + 1).split("?")[0];
}

function engineActivity(name: string) {
  if (name.includes("rapier")) return "Downloading physics engine";
  if (name.startsWith("GameCanvas")) return "Downloading Summit terrain";
  if (name.startsWith("vendor-three")) return "Downloading 3D renderer";
  if (name.startsWith("vendor-sync")) return "Downloading multiplayer code";
  return "Downloading engine and terrain";
}

class Transfer {
  name: string;
  size: number;
  loaded = 0;
  done = false;
  cached = false;

  constructor(name: string, size = 0) {
    this.name = name;
    this.size = size;
  }

  get fraction() {
    if (this.done) return 1;
    return this.size ? Math.min(1, this.loaded / this.size) : 0;
  }
}

// Give the engine and models most of the bar. Only advance on measured
// transfers or actual startup milestones, including work after the last byte.
function progress(
  stage: Stage,
  files: Transfer[],
  planned: boolean,
): [number, string] {
  switch (stage) {
    case "audio":
      return [0, "Initializing audio"];
    case "engine": {
      if (!planned) return [5, engineActivity("")];
      let total = 0,
        ready = 0,
        largest: Transfer | undefined;
      for (const item of files) {
        // Rapier's small initializer is requested later, inside the canvas.
        if (!/\.(js|css)$/.test(item.name) || item.name.startsWith("rapier-"))
          continue;
        total += item.size;
        if (item.done) ready += item.size;
        else if (!largest || item.size > largest.size) largest = item;
      }
      if (!largest) return [40, "Starting game engine"];
      return [5 + (35 * ready) / total, engineActivity(largest.name)];
    }
    case "models": {
      const models = files.filter((item) => item.name.endsWith(".glb"));
      const pending = models.filter((item) => item.fraction < 1);
      if (!pending.length) return [75, "Preparing 3D models"];
      const ready = models.reduce((sum, item) => sum + item.fraction, 0);
      const name = fileName(pending[0].name)
        .split(/[.-]/)[0]
        .replace("ScreenMount", "Screen mount");
      const more = pending.length > 1 ? ` + ${pending.length - 1}` : "";
      return [
        40 + (35 * ready) / models.length,
        `Loading models · ${name}${more}`,
      ];
    }
    case "renderer":
      return [75, "Initializing renderer"];
    case "physics": {
      const textures = files.filter((item) => item.name.endsWith(".webp"));
      const ready = textures.filter((item) => item.done).length;
      if (!planned || !ready) return [80, "Initializing physics and textures"];
      if (ready === textures.length) return [90, "Building Summit"];
      return [
        80 + (10 * ready) / textures.length,
        `Loading textures · ${ready} of ${textures.length}`,
      ];
    }
    case "frame":
      return [95, "Rendering first frame"];
  }
}

export class Startup {
  private readonly started = performance.now();
  private readonly files = new Map<string, Transfer>();
  private readonly planned: boolean;
  private stage: Stage = "audio";
  private sound: Sound = "waiting";
  private bank = new Transfer("");
  private listener?: () => void;
  private frame?: number;

  constructor(sizes: Record<string, number>) {
    for (const [name, size] of Object.entries(sizes)) {
      if (name.endsWith(".wav")) this.bank = new Transfer(name, size);
      else this.files.set(name, new Transfer(name, size));
    }
    this.planned = this.files.size > 0;
  }

  // Coalesce concurrent loader callbacks without rendering the game tree.
  private changed() {
    if (!this.listener || this.frame !== undefined) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      this.listener?.();
    });
  }

  subscribe(listener: () => void) {
    this.listener = listener;
    let observer: PerformanceObserver | undefined;
    if (
      globalThis.PerformanceObserver?.supportedEntryTypes?.includes("resource")
    ) {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          this.resource(entry as PerformanceResourceTiming);
      });
      observer.observe({ type: "resource", buffered: true });
    }
    return () => {
      observer?.disconnect();
      this.listener = undefined;
      if (this.frame !== undefined) cancelAnimationFrame(this.frame);
      this.frame = undefined;
    };
  }

  // Resource Timing sees module preloads and image requests that don't have
  // progress callbacks. Count a URL once, even if an import reuses a preload.
  resource(
    entry: Pick<
      PerformanceResourceTiming,
      "name" | "startTime" | "transferSize" | "encodedBodySize"
    > & { workerStart?: number },
  ) {
    // Browsers may report no size for files the service worker supplies.
    const saved = !!entry.workerStart && !entry.encodedBodySize;
    if (entry.startTime < this.started || !(entry.encodedBodySize || saved))
      return;
    const url = new URL(entry.name);
    if (url.origin !== location.origin) return;
    // Vite also serves tiny JS modules that export an asset URL at this
    // same path. Those aren't the model or texture requests themselves.
    if (
      !this.planned &&
      ["import", "url", "inline"].some((key) => url.searchParams.has(key))
    )
      return;
    const name = this.planned ? fileName(url.pathname) : url.pathname;
    const audio = this.planned
      ? name === this.bank.name
      : name.endsWith(".wav");
    let item = audio ? this.bank : this.files.get(name);
    if (!item && !this.planned && /\.(js|tsx?|css|glb|webp)$/.test(name)) {
      // In development the module graph is served directly, without a build.
      item = new Transfer(name);
      this.files.set(name, item);
    }
    if (!item || item.done) return;
    item.done = true;
    item.loaded = entry.encodedBodySize || item.size;
    item.cached = saved || entry.transferSize === 0;
    this.changed();
  }

  advance(stage: Stage) {
    // Canvas effects may replay or commit together on a warm start.
    if (stages.indexOf(stage) <= stages.indexOf(this.stage)) return;
    this.stage = stage;
    this.listener?.();
  }

  model(url: string) {
    const name = this.planned
      ? fileName(url)
      : new URL(url, location.href).pathname;
    const item = this.files.get(name) ?? new Transfer(name);
    this.files.set(name, item);
    this.advance("models");
    return ({ loaded, total }: ProgressEvent) => {
      if (item.done) return;
      item.size ||= total;
      item.loaded = loaded;
      this.changed();
    };
  }

  audio(sound: Sound, loaded = 0, total = 0) {
    this.sound = sound;
    this.bank.size ||= total;
    if (!this.bank.done && loaded) this.bank.loaded = loaded;
    this.changed();
  }

  snapshot() {
    let loaded = 0,
      remaining = 0,
      cached = 0;
    const files = [...this.files.values()];
    for (const item of files) {
      if (item.cached) cached++;
      else loaded += item.loaded;
      if (!item.done) remaining += Math.max(0, item.size - item.loaded);
    }
    // The sample bank can keep streaming after Play. It never gates the bar.
    const [percent, activity] = progress(this.stage, files, this.planned);
    return {
      percent: Math.floor(percent),
      activity,
      loaded,
      total: this.planned ? loaded + remaining : 0,
      cached,
      sound: this.sound,
      bank: { ...this.bank },
    };
  }
}

export let startup: Startup | undefined;

export function beginStartup(sizes: Record<string, number>) {
  startup = new Startup(sizes);
  return startup;
}

export function endStartup() {
  startup = undefined;
}
