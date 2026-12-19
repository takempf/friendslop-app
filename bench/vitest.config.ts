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
    include: ["bench/*.bench.{ts,tsx}", "bench/camera.test.tsx"],
    fileParallelism: false,
    environment: "happy-dom",
    silent: false,
    reporters: ["verbose"],
    testTimeout: 600000,
  },
});
