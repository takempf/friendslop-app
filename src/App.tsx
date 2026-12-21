import {
  Component,
  useCallback,
  useEffect,
  lazy,
  Suspense,
  useState,
} from "react";
import { Button, Progress, Stack } from "tk-design-system";
import { audioManager } from "./audio/AudioManager";
import { savedDevice } from "./audio/devicePreferences";
import { gameFont } from "./utils/gameFont";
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

const GameSession = lazy(() =>
  withGameFont(import("./components/Game/GameSession")),
);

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
const Benchmark = lazy(() => withGameFont(import("./benchmark/Benchmark")));
type JoinState = "idle" | "starting" | "loading" | "ready" | "error";

function App() {
  useEffect(() => {
    performance.mark("friendslop-lobby");
  }, []);
  const [state, setState] = useState<JoinState>("idle");
  const loading = state === "starting" || state === "loading";
  const handleSceneReady = useCallback(() => {
    performance.mark("friendslop-scene");
    setState("ready");
  }, []);

  if (new URLSearchParams(window.location.search).has("benchmark")) {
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
    setState("starting");
    try {
      await audioManager.init();
    } catch {
      setState("error");
      return;
    }
    const savedVol = localStorage.getItem("friendslop_masterVolume");
    if (savedVol !== null) audioManager.setMasterVolume(Number(savedVol));
    if (localStorage.getItem("friendslop_masterMuted") === "true")
      audioManager.setMasterMuted(true);
    if (localStorage.getItem("friendslop_micMuted") === "true")
      audioManager.setMicMuted(true);
    // The microphone opens later with the session, on the device set here.
    const mic = savedDevice("input");
    const speaker = savedDevice("output");
    if (mic !== "default") audioManager.setInputDevice(mic).catch(console.warn);
    if (speaker !== "default")
      audioManager.setOutputDevice(speaker).catch(console.warn);

    setState("loading");
  };

  const lobby = (
    <main
      className={css.startScreen}
      onClick={loading ? undefined : handleStart}
    >
      <Stack align="center" gap={5} className={css.startContent}>
        <img
          src="./friend-slop-3d.avif"
          alt="Friend Slop 3D"
          className={css.logoImage}
        />
        {loading ? (
          <Progress
            className={css.loading}
            value={null}
            showValue={false}
            label={<span role="status">Loading Summit…</span>}
          />
        ) : (
          <>
            <Button
              type="button"
              size="lg"
              variant="primary"
              className={css.join}
              aria-describedby="join-hint"
            >
              Join lobby
            </Button>
            <p id="join-hint" role="status" className={css.startHint}>
              {state === "error"
                ? "Audio couldn't start. Check your audio settings and try again."
                : "Joining enables game audio. Voice chat is optional."}
            </p>
          </>
        )}
      </Stack>
    </main>
  );

  return (
    <SessionBoundary>
      {state !== "ready" && lobby}
      {(state === "loading" || state === "ready") && (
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
