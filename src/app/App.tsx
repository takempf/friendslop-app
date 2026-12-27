import {
  Component,
  useCallback,
  useEffect,
  lazy,
  Suspense,
  useState,
} from "react";
import {
  Button,
  Field,
  Progress,
  Select,
  Stack,
  Switch,
} from "tk-design-system";
import { audioManager } from "@/engine/audio/AudioManager";
import {
  microphoneEnabled,
  saveMicrophoneEnabled,
  savedDevice,
  speakersEnabled,
} from "@/engine/audio/devicePreferences";
import { useAudioSettings } from "@/ui/useAudioSettings";
import {
  beginStartup,
  endStartup,
  startup,
  type Startup,
} from "@/engine/startup";
import {
  enterLobby,
  savedOffline,
  saveOffline,
  startPlaying,
} from "@/engine/updates";
import { gameFont } from "@/utils/gameFont";
import css from "./App.module.css";

// Canvas textures keep the font used on first draw. Load the variable face
// alongside the scene bundle and allow the system fallback if it fails.
async function withGameFont<T>(bundle: Promise<T>) {
  const [scene] = await Promise.all([
    bundle,
    document.fonts?.load(gameFont(16)).catch(() => undefined),
  ]);
  return scene;
}

const GameSession = lazy(async () => {
  const session = await withGameFont(import("./GameSession"));
  startup?.advance("renderer");
  return session;
});

function size(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 999500) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

function LoadingSummit({ progress }: { progress: Startup }) {
  const [state, setState] = useState(() => progress.snapshot());
  useEffect(() => {
    const update = () => setState(progress.snapshot());
    const unsubscribe = progress.subscribe(update);
    update();
    return unsubscribe;
  }, [progress]);
  const { percent, activity, loaded, total, cached, sound, bank } = state;
  const audio = {
    waiting: "Waiting",
    loading: bank.size
      ? `${size(bank.loaded)} / ${size(bank.size)}`
      : size(bank.loaded),
    decoding: "Decoding…",
    ready: bank.cached ? "Cached" : `${size(bank.loaded)} · Ready`,
    fallback: "Synthesized",
  };
  return (
    <div className={css.loading}>
      <Progress
        value={percent}
        label="Loading Summit"
        aria-describedby="join-activity"
      />
      <div id="join-activity" role="status" className={css.activity}>
        {activity}
      </div>
      <dl className={css.transfers}>
        <div>
          <dt>Game files{cached > 0 && ` · ${cached} cached`}</dt>
          <dd>
            {size(loaded)}
            {total > loaded && ` / ~${size(total)}`}
          </dd>
        </div>
        <div>
          <dt>Sound effects</dt>
          <dd>{audio[sound]}</dd>
        </div>
      </dl>
    </div>
  );
}

// Own capture across the splash, loading and play. The offline benchmark
// never mounts this component, and a failed session releases the device.
function SessionMicrophone() {
  useEffect(() => {
    let active = true;
    const unsubscribe = audioManager.subscribeMicrophone(() => {
      // A failed request leaves the switch off. Only retry on another opt-in.
      if (audioManager.microphoneState() === "blocked")
        saveMicrophoneEnabled(false);
    });
    // Skip Strict Mode's discarded first mount before asking permission.
    queueMicrotask(() => {
      if (!active) return;
      const mic = savedDevice("input");
      if (mic !== "default")
        audioManager.setInputDevice(mic).catch(console.warn);
      void audioManager.setMicMuted(!microphoneEnabled());
    });
    return () => {
      active = false;
      unsubscribe();
      audioManager.stopLocalStream();
    };
  }, []);
  return null;
}

function LobbyAudio() {
  const audio = useAudioSettings();
  return (
    <div className={css.audio}>
      <div className={css.device}>
        <Field.Root className={css.toggle}>
          <Field.Label>Microphone</Field.Label>
          <Switch
            aria-label="Microphone"
            checked={audio.micEnabled}
            onCheckedChange={audio.toggleMic}
          />
        </Field.Root>
        <Select size="sm" aria-label="Microphone device" {...audio.input} />
      </div>
      <div className={css.device}>
        <Field.Root className={css.toggle}>
          <Field.Label>Speakers</Field.Label>
          <Switch
            aria-label="Speakers"
            checked={audio.speakers}
            onCheckedChange={audio.toggleSpeakers}
          />
        </Field.Root>
        <Select size="sm" aria-label="Speaker device" {...audio.output} />
      </div>
      <p role="status" className={audio.warning ? css.warning : css.startHint}>
        {audio.warning ||
          (audio.mic === "requesting"
            ? "Waiting for microphone permission. You can still join."
            : audio.mic === "on"
              ? "Microphone on. Voice chat starts when you join."
              : "")}
      </p>
    </div>
  );
}

function SessionLoadError() {
  return (
    <main className={css.startScreen}>
      <Stack align="center" className={css.startContent}>
        <p role="alert">
          The game couldn't load. Check your connection and reload.
        </p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </Stack>
    </main>
  );
}

class SessionBoundary extends Component<{ children: React.ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <SessionLoadError /> : this.props.children;
  }
}
const Benchmark = lazy(async () => {
  if (!(await startPlaying())) return { default: () => null };
  return withGameFont(import("@/benchmark/Benchmark"));
});
type JoinState =
  "idle" | "ready" | "error" | { progress: Startup; audioReady: boolean };

function App() {
  const benchmark = new URLSearchParams(window.location.search).has(
    "benchmark",
  );
  useEffect(() => {
    if (benchmark) return;
    performance.mark("friendslop-lobby");
    enterLobby();
  }, [benchmark]);
  const [state, setState] = useState<JoinState>("idle");
  const [sizes] = useState<Record<string, number>>(() => {
    const data = document.getElementById("startup-sizes")?.textContent;
    return data ? JSON.parse(data) : {};
  });
  const download = Object.values(sizes).reduce((sum, bytes) => sum + bytes, 0);
  const loading = typeof state === "object";
  const handleSceneReady = useCallback(() => {
    performance.mark("friendslop-scene");
    endStartup();
    setState("ready");
    // Everything just downloaded is still in the browser's own cache.
    saveOffline();
  }, []);

  if (benchmark) {
    return (
      <SessionBoundary>
        <Suspense
          fallback={<main className={css.startScreen}>Loading benchmark…</main>}
        >
          <Benchmark />
        </Suspense>
      </SessionBoundary>
    );
  }
  const handleStart = async () => {
    if (loading) return;
    performance.mark("friendslop-join");
    const progress = beginStartup(sizes);
    setState({ progress, audioReady: false });
    try {
      await audioManager.init();
      if (!(await startPlaying())) return;
    } catch {
      endStartup();
      setState("error");
      return;
    }
    const savedVol = localStorage.getItem("friendslop_masterVolume");
    if (savedVol !== null) audioManager.setMasterVolume(Number(savedVol));
    audioManager.setMasterMuted(!speakersEnabled());
    const speaker = savedDevice("output");
    if (speaker !== "default")
      audioManager.setOutputDevice(speaker).catch(console.warn);

    progress.advance("engine");
    setState({ progress, audioReady: true });
  };

  const lobby = (
    <main className={css.startScreen}>
      <div className={css.startContent}>
        <img
          src="./friend-slop-3d.avif"
          alt="Friend Slop 3D"
          className={css.logoImage}
        />
        {loading ? (
          <LoadingSummit progress={state.progress} />
        ) : (
          <>
            <Stack gap={2} align="center">
              <Button
                type="button"
                size="lg"
                variant="primary"
                className={css.join}
                onClick={handleStart}
                aria-describedby={
                  download || state === "error" ? "join-hint" : undefined
                }
              >
                Join lobby
              </Button>
              {state === "error" ? (
                <p id="join-hint" role="alert" className={css.warning}>
                  Audio couldn't start. Check your audio settings and try again.
                </p>
              ) : (
                download > 0 && (
                  <span id="join-hint" className={css.estimate}>
                    {savedOffline()
                      ? "Summit · Downloaded"
                      : `Summit · ~${size(download)} on first join`}
                  </span>
                )
              )}
            </Stack>
            <LobbyAudio />
          </>
        )}
      </div>
    </main>
  );

  return (
    <SessionBoundary>
      <SessionMicrophone />
      {state !== "ready" && lobby}
      {((loading && state.audioReady) || state === "ready") && (
        <Suspense fallback={null}>
          <GameSession
            sceneReady={state === "ready"}
            onSceneReady={handleSceneReady}
          />
        </Suspense>
      )}
    </SessionBoundary>
  );
}
export default App;
