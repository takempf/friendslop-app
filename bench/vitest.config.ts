import { defineConfig } from "vitest/config";
import { createRequire } from "node:module";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: [
      { find: "@", replacement: resolve(import.meta.dirname, "../src") },
      {
        find: /^three$/,
        replacement: createRequire(import.meta.url).resolve("three"),
      },
    ],
  },
  test: {
    // Install the area light lookup textures on the renderer's aliased Three instance.
    server: { deps: { inline: [/three\/examples\/jsm\/lights\//] } },
    include: ["bench/*.bench.{ts,tsx}", "bench/camera.test.tsx"],
    fileParallelism: false,
    environment: "happy-dom",
    // Keep Node's own localStorage from shadowing happy-dom's (Node 25+).
    execArgv: ["--no-experimental-webstorage"],
    silent: false,
    reporters: ["verbose"],
    testTimeout: 600000,
  },
});
