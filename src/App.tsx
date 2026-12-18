import { Component, useEffect, lazy, Suspense, useState } from "react";
import { Button, Stack } from "tk-design-system";
import { audioManager } from "./audio/AudioManager";
import css from "./App.module.css";

// Keep the lobby screen independent of the 3D, physics and networking bundles.
const GameSession = lazy(() =>
  import("./components/Game/GameSession").catch((error: unknown) => {
    console.error("Game session failed to load", error);
    return { default: SessionLoadError };
  }),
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
const Benchmark = lazy(() => import("./benchmark/Benchmark"));
type JoinState = "idle" | "starting" | "ready" | "error";

function App() {
  useEffect(() => {
    performance.mark("friendslop-lobby");
  }, []);
  const [state, setState] = useState<JoinState>("idle");
  const loading = state === "starting" || state === "ready";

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

    setState("ready");
  };

  const lobby = (
    <main className={css.startScreen} onClick={handleStart}>
      <Stack align="center" gap={5} className={css.startContent}>
        <img
          src="./friend-slop-3d.avif"
          alt="Friend Slop 3D"
          className={css.logoImage}
        />
        <Button
          type="button"
          size="lg"
          variant="primary"
          loading={loading}
          className={css.join}
          aria-describedby="join-hint"
        >
          Join lobby
        </Button>
        <p id="join-hint" role="status" className={css.startHint}>
          {state === "error"
            ? "Audio couldn't start. Check your audio settings and try again."
            : loading
              ? "Joining the lobby…"
              : "Joining enables game audio. Voice chat is optional."}
        </p>
      </Stack>
    </main>
  );

  return state === "ready" ? (
    <SessionBoundary>
      <Suspense fallback={lobby}>
        <GameSession />
      </Suspense>
    </SessionBoundary>
  ) : (
    lobby
  );
}
export default App;
