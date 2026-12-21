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
    // Use the renderer's Three instance for GLB geometry and area lights.
    server: { deps: { inline: [/three\/examples\/jsm\//] } },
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
