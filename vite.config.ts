import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import mkcert from "vite-plugin-mkcert";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), mkcert()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: {
    proxy: {
      "/party": {
        target: "http://127.0.0.1:1999",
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
            { name: "vendor-sync", test: /\/(?:yjs|y-webrtc|partykit)\// },
          ],
        },
      },
    },
  },
});
