// Keep locks and controller identity local to this deployment on a shared origin.
const workerURL = new URL("./sw.js", location.href).href;
const playing = "friendslop:playing:" + workerURL;
let joined = false;
let registered = false;
let reloading = false;

// Without Web Locks, let the browser activate once the old clients are gone.
async function applyUpdate(registration: ServiceWorkerRegistration) {
  if (!registration.waiting || joined || reloading || !navigator.locks) return;
  await navigator.locks
    .request(playing, { ifAvailable: true }, (lock) => {
      const next = registration.waiting;
      if (!lock || joined || reloading || !next) return;
      // Posting is asynchronous. Keep a concurrent join behind this lock until
      // the replacement has taken control or the install has been discarded.
      // Never hold up play for long if the browser doesn't finish the switch.
      return new Promise<void>((resolve) => {
        setTimeout(resolve, 5000);
        const changed = () => {
          if (next.state === "activated" || next.state === "redundant") {
            next.removeEventListener("statechange", changed);
            resolve();
          }
        };
        next.addEventListener("statechange", changed);
        next.postMessage("activate");
      });
    })
    .catch((error) => console.warn("Update deferred", error));
}

// Watch before registration. Another tab can replace our controller even
// if our own attempt to register stalls or fails. A first claim is silent.
const workers = import.meta.env.PROD ? navigator.serviceWorker : undefined;
let previous = workers?.controller;
function checkController() {
  if (previous === workers?.controller) return;
  const replacing = previous?.scriptURL === workerURL;
  previous = workers?.controller;
  if (replacing && savedOffline() && !joined && !reloading) {
    reloading = true;
    window.location.reload();
  }
}
workers?.addEventListener("controllerchange", checkController);

async function register() {
  const worker = await navigator.serviceWorker.register("./sw.js", {
    updateViaCache: "none",
  });
  const watch = () => {
    const next = worker.installing;
    next?.addEventListener("statechange", () => {
      if (next.state === "installed" && savedOffline())
        void applyUpdate(worker);
    });
  };
  worker.addEventListener("updatefound", watch);
  // The browser may have found the release while the page was loading.
  watch();
  void applyUpdate(worker);
  // Installed apps can stay open for days, so look again on return.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || joined || reloading) return;
    void applyUpdate(worker);
    worker.update().catch(() => undefined);
  });
}

/** Store the game for later visits and offline play. */
export function saveOffline() {
  if (registered || !workers) return;
  registered = true;
  register().catch((error) => {
    registered = false;
    console.warn("Offline copy unavailable", error);
  });
}

/** Whether the game is controlled by this deployment's worker. */
export function savedOffline() {
  return workers?.controller?.scriptURL === workerURL;
}

/** Visitors download nothing extra until they play or install the game. */
export function enterLobby() {
  const installed =
    (navigator as Navigator & { standalone?: boolean }).standalone ||
    ["standalone", "fullscreen"].some(
      (mode) => window.matchMedia(`(display-mode: ${mode})`).matches,
    );
  if (installed || savedOffline()) saveOffline();
}

/** Wait for permission to load this page's game chunks. A competing update
 * reloads the lobby instead. Keep the shared lock until this page closes. */
export async function startPlaying() {
  if (!import.meta.env.PROD || joined) return true;
  if (navigator.locks) {
    await new Promise<void>((resolve) => {
      navigator.locks
        .request(playing, { mode: "shared" }, () => {
          resolve();
          if (!reloading) return new Promise<void>(() => {});
        })
        .catch(() => resolve());
    });
  }
  // The lock grant and controllerchange are separate tasks.
  checkController();
  if (reloading) return false;
  joined = true;
  return true;
}
