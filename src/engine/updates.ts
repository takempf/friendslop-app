// Keeps the installed game current. A new release downloads in the background
// and replaces the old one from the lobby, never while someone is playing.
const playing = "friendslop:playing";
let joined = false;
let registered = false;

// Another tab may be in a game that still needs the old release's files.
async function applyUpdate({ waiting }: ServiceWorkerRegistration) {
  if (!waiting || joined) return;
  const activate = () => {
    if (!joined) waiting.postMessage("activate");
  };
  if (!navigator.locks) return activate();
  await navigator.locks.request(playing, { ifAvailable: true }, (lock) => {
    if (lock) activate();
  });
}

async function register() {
  const container = navigator.serviceWorker;
  // The first worker claims this page without replacing any files.
  let controlled = !!container.controller;
  container.addEventListener("controllerchange", () => {
    if (controlled && !joined) window.location.reload();
    controlled = true;
  });
  const worker = await container.register("./sw.js", {
    updateViaCache: "none",
  });
  const watch = () => {
    const next = worker.installing;
    next?.addEventListener("statechange", () => {
      if (next.state === "installed" && container.controller)
        void applyUpdate(worker);
    });
  };
  worker.addEventListener("updatefound", watch);
  // The browser may have found the release while the page was loading.
  watch();
  void applyUpdate(worker);
  // Installed apps can stay open for days, so look again on return.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || joined) return;
    void applyUpdate(worker);
    worker.update().catch(() => undefined);
  });
}

/** Store the game for later visits and offline play. */
export function saveOffline() {
  if (registered || !import.meta.env.PROD || !("serviceWorker" in navigator))
    return;
  registered = true;
  register().catch((error) => console.warn("Offline copy unavailable", error));
}

/** Whether this page and its game files come from the saved copy. */
export function savedOffline() {
  return !!navigator.serviceWorker?.controller;
}

/** Visitors download nothing extra until they play or install the game. */
export function enterLobby() {
  const installed = ["standalone", "fullscreen"].some(
    (mode) => window.matchMedia(`(display-mode: ${mode})`).matches,
  );
  if (installed || savedOffline()) saveOffline();
}

/** Hold back updates in every tab until this page closes or reloads. */
export function startPlaying() {
  if (joined) return;
  joined = true;
  void navigator.locks?.request(
    playing,
    { mode: "shared" },
    () => new Promise(() => {}),
  );
}
