import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { writeWorker } from "./build";

// Run the generated worker against a real server and an in-memory cache.
type Handler = (event: object) => void;
let root: string, server: Server, scope: string;
let requests: string[], offline: boolean, stale: Map<string, string>;
let store: Map<string, Map<string, Response>>;

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "friendslop-sw-"));
  requests = [];
  offline = false;
  stale = new Map();
  store = new Map();
  server = createServer((request, response) => {
    const name = request.url!.replace("/friendslop-app/", "");
    requests.push(name);
    if (offline) return request.socket.destroy();
    try {
      const file = path.join(root, name || "index.html");
      response.end(stale.get(name) ?? readFileSync(file));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  scope = `http://127.0.0.1:${port}/friendslop-app/`;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
  rmSync(root, { recursive: true });
});

const caches = {
  keys: async () => [...store.keys()],
  delete: async (name: string) => store.delete(name),
  open: async (name: string) => {
    const files = store.get(name) ?? new Map<string, Response>();
    store.set(name, files);
    return {
      match: async (url: string) => files.get(url)?.clone(),
      put: async (url: string, response: Response) => {
        const body = await response.arrayBuffer();
        files.set(url, new Response(body));
      },
    };
  },
};

async function release(files: Record<string, string>) {
  rmSync(root, { recursive: true });
  mkdirSync(path.join(root, "assets"), { recursive: true });
  for (const [name, text] of Object.entries(files))
    writeFileSync(path.join(root, name), text);
  await writeWorker(root);
  const handlers = new Map<string, Handler>();
  let skipped = 0;
  const self = {
    registration: { scope },
    clients: { claim: async () => undefined },
    skipWaiting: async () => void skipped++,
    addEventListener: (type: string, handler: Handler) =>
      handlers.set(type, handler),
  };
  runInNewContext(readFileSync(path.join(root, "sw.js"), "utf8"), {
    self,
    caches,
    crypto,
    btoa,
    // Browsers refuse to change a no-cors image request or a navigation.
    fetch: (input: Request | string, init?: RequestInit) => {
      if (typeof input !== "string" && init)
        throw new TypeError("Can't change this request");
      return fetch(input, init);
    },
    URL,
  });
  const run = async (type: string, data?: unknown) => {
    let work: unknown;
    handlers.get(type)!({ data, waitUntil: (p: unknown) => (work = p) });
    await work;
  };
  return {
    install: () => run("install"),
    activate: () => run("activate"),
    message: (data: string) => run("message", data),
    skipped: () => skipped,
    async get(name: string, method = "GET") {
      let response: Promise<Response> | undefined;
      handlers.get("fetch")!({
        request: new Request(new URL(name, scope), { method }),
        respondWith: (p: Promise<Response>) => (response = p),
      });
      return response && (await (await response).text());
    },
  };
}

const first = {
  "index.html": "page 1",
  "icon.png": "icon 1",
  "notes.md": "credits",
  "assets/game-aaa.js": "game 1",
  "assets/model-bbb.glb": "model",
};
const second = {
  "index.html": "page 2",
  "icon.png": "icon 2",
  "assets/game-ccc.js": "game 2",
  "assets/model-bbb.glb": "model",
};

it("plays the whole game offline after one install", async () => {
  const worker = await release(first);
  await worker.install();
  await worker.activate();
  offline = true;
  expect(await worker.get("")).toBe("page 1");
  expect(await worker.get("?benchmark#view")).toBe("page 1");
  expect(await worker.get("index.html")).toBe("page 1");
  expect(await worker.get("icon.png")).toBe("icon 1");
  expect(await worker.get("assets/game-aaa.js")).toBe("game 1");
  // Signaling, uploads and other sites are never intercepted.
  expect(await worker.get("signaling/room")).toBeUndefined();
  expect(await worker.get("toString")).toBeUndefined();
  expect(await worker.get("", "POST")).toBeUndefined();
  expect(await worker.get("https://example.com/icon.png")).toBeUndefined();
});

it("downloads only what changed, then clears the old release", async () => {
  const old = await release(first);
  await old.install();
  await old.activate();
  store.set("another-project", new Map());
  requests.length = 0;
  const next = await release(second);
  await next.install();
  expect(requests.sort()).toEqual(["", "assets/game-ccc.js", "icon.png"]);
  // A game in progress still loads the release it started with.
  expect(await old.get("assets/game-aaa.js")).toBe("game 1");
  expect(await old.get("")).toBe("page 1");
  expect(next.skipped()).toBe(0);
  await next.message("activate");
  expect(next.skipped()).toBe(1);
  await next.activate();
  expect(await next.get("")).toBe("page 2");
  expect(await next.get("icon.png")).toBe("icon 2");
  expect(store.size).toBe(2);
  expect(store.has("another-project")).toBe(true);
  expect(
    [...store.values()].flatMap((files) => [...files.keys()]),
  ).not.toContain(`${scope}assets/game-aaa.js`);
});

it("rejects a stale page from the CDN and succeeds on the next try", async () => {
  const old = await release(first);
  await old.install();
  await old.activate();
  const next = await release(second);
  stale.set("", "page 1");
  await expect(next.install()).rejects.toThrow();
  expect(await old.get("")).toBe("page 1");
  stale.clear();
  requests.length = 0;
  await next.install();
  await next.activate();
  // Files saved by the failed attempt are kept.
  expect(requests).not.toContain("assets/model-bbb.glb");
  expect(await next.get("")).toBe("page 2");
});

it("fails an install with a missing file", async () => {
  const worker = await release(first);
  rmSync(path.join(root, "assets/model-bbb.glb"));
  await expect(worker.install()).rejects.toThrow();
});

it("fetches again if the browser evicted a file", async () => {
  const worker = await release(first);
  await worker.install();
  store.clear();
  expect(await worker.get("icon.png")).toBe("icon 1");
});

it("changes the worker only when the build changes", async () => {
  await release(first);
  const read = () => readFileSync(path.join(root, "sw.js"), "utf8");
  const before = read();
  await release(first);
  expect(read()).toBe(before);
  await release({ ...first, "icon.png": "icon 2" });
  expect(read()).not.toBe(before);
  expect(before).not.toContain("notes.md");
});

it("doesn't copy a stale or incomplete cached asset into a new release", async () => {
  const old = await release(first);
  await old.install();
  await old.activate();
  const files = [...store.values()][0];
  files.set(scope + "assets/model-bbb.glb", new Response("partial"));
  const next = await release(second);
  await next.install();
  await next.activate();
  offline = true;
  expect(await next.get("assets/model-bbb.glb")).toBe("model");
});

it("doesn't mix a replacement asset into the running release on eviction", async () => {
  const worker = await release(first);
  await worker.install();
  await worker.activate();
  store.clear();
  stale.set("assets/game-aaa.js", "different game");
  await expect(worker.get("assets/game-aaa.js")).rejects.toThrow();
});

it("doesn't let a temporary cache error take down online startup", async () => {
  const worker = await release(first);
  await worker.install();
  await worker.activate();
  const original = caches.open;
  try {
    caches.open = async () => {
      throw new Error("storage unavailable");
    };
    expect(await worker.get("")).toBe("page 1");
  } finally {
    caches.open = original;
  }
});
