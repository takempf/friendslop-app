// Added by the build: every published file and its content hash. A change
// to any of them changes this script, which is how browsers find an update.
declare const FILES: Record<string, string>;
declare const VERSION: string;
declare const self: ServiceWorkerGlobalScope;

// Cache names are shared by every site on the origin, and GitHub Pages
// puts all of an account's projects on one.
const prefix = `friendslop:${self.registration.scope}:`;
const cacheName = prefix + VERSION;

async function gameCaches() {
  return (await caches.keys()).filter((name) => name.startsWith(prefix));
}

// Cache.match doesn't apply Fetch integrity. Verify the actual bytes before
// promoting a response from a previous or interrupted install.
async function matches(response: Response, hash: string) {
  const bytes = await response.clone().arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return (
    "sha256-" + btoa(String.fromCharCode(...new Uint8Array(digest))) === hash
  );
}

// Install a complete release or nothing. The integrity check rejects a CDN
// edge that still serves the previous release under an unhashed name.
async function install() {
  const cache = await caches.open(cacheName);
  const previous = await Promise.all(
    (await gameCaches()).map((name) => caches.open(name)),
  );
  const queue = Object.entries(FILES);
  const download = async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [path, hash] = next;
      const url = new URL(path, self.registration.scope).href;
      // Asset names contain their hash, so only new ones need the network.
      // This also resumes an interrupted install.
      const hashed = path.startsWith("assets/");
      let response: Response | undefined;
      if (hashed)
        for (const old of previous) {
          const saved = await old.match(url);
          if (saved?.ok && (await matches(saved, hash))) {
            response = saved;
            break;
          }
        }
      response ??= await fetch(url, {
        integrity: hash,
        cache: hashed ? "default" : "no-cache",
      });
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      await cache.put(url, response);
    }
  };
  await Promise.all(Array.from({ length: 6 }, download));
}

async function activate() {
  const old = (await gameCaches()).filter((name) => name !== cacheName);
  await Promise.all(old.map((name) => caches.delete(name)));
  await self.clients.claim();
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));

// The lobby sends this once nobody is playing. See src/engine/updates.ts.
self.addEventListener("message", (event) => {
  if (event.data === "activate") event.waitUntil(self.skipWaiting());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const scope = self.registration.scope;
  const url = request.url.split(/[?#]/)[0];
  if (request.method !== "GET" || !url.startsWith(scope)) return;
  const path = url.slice(scope.length);
  const page = path === "" || path === "index.html";
  if (!page && !Object.hasOwn(FILES, path)) return;
  event.respondWith(
    caches
      .open(cacheName)
      .then((cache) => cache.match(page ? scope : url))
      // The browser can evict files under storage pressure. Fetch those by
      // address: images and direct visits can't add a check to their request.
      .catch(() => undefined)
      .then(
        (cached) =>
          cached ??
          (page ? fetch(request) : fetch(url, { integrity: FILES[path] })),
      ),
  );
});
