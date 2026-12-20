/// <reference types="vitest/config" />
import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import mkcert from "vite-plugin-mkcert";

// https://vite.dev/config/
export default defineConfig({
  // Vitest runs Vite in serve mode, where mkcert would fetch its binary from the
  // unauthenticated GitHub API and hit rate limits on shared CI runners.
  plugins: [react(), tailwindcss(), ...(process.env.VITEST ? [] : [mkcert()])],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  test: {
    // Node 25+ defines a global localStorage that is undefined without
    // --localstorage-file and shadows happy-dom's storage.
    execArgv: ["--no-experimental-webstorage"],
  },
  server: {
    proxy: {
      "/signaling": {
        target: "http://127.0.0.1:8787",
        ws: true,
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-three", test: /\/three\//, priority: 5 },
            // React and the preload helper are also needed by the lobby.
            {
              name: "vendor-r3f",
              entriesAware: true,
              test: /\/(?:@react-three|postprocessing)\//,
            },
            { name: "vendor-sync", test: /\/(?:yjs|y-webrtc)\// },
          ],
        },
      },
    },
  },
});
