import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, "../../src") } },
  test: {
    include: ["bench/voice/*.integration.mjs"],
    execArgv: ["--no-experimental-webstorage"],
    testTimeout: 15000,
    reporters: ["verbose"],
  },
});
