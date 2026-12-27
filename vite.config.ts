/// <reference types="vitest/config" />
import path from "path";
import { gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import mkcert from "vite-plugin-mkcert";
import { serviceWorker } from "./serviceWorker/build.ts";

// Estimate a cold join without fetching anything before the user clicks.
// Follow the session's static imports, excluding the lobby, benchmark and
// optional performance overlay. Rapier imports its initializer on demand.
function startupSizes(): Plugin {
  return {
    name: "startup-sizes",
    apply: "build",
    // Vite fills in dynamic import preload lists after transforming HTML.
    // Read the final chunks so these bytes are included too.
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const html = bundle["index.html"];
        if (html?.type !== "asset") return;
        const files = new Set<string>();
        const visit = (name: string) => {
          if (files.has(name)) return;
          files.add(name);
          const item = bundle[name];
          if (item?.type !== "chunk") return;
          item.imports.forEach(visit);
          item.viteMetadata?.importedCss.forEach(visit);
          item.viteMetadata?.importedAssets.forEach(visit);
        };
        for (const item of Object.values(bundle)) {
          if (item.type === "chunk" && item.isEntry) visit(item.fileName);
        }
        const lobby = new Set(files);
        // Audio is referenced by the lobby but fetched only after Join.
        for (const name of lobby) {
          if (name.endsWith(".wav")) lobby.delete(name);
        }
        for (const item of Object.values(bundle)) {
          if (
            item.type === "chunk" &&
            ["GameSession", "rapier"].includes(item.name)
          )
            visit(item.fileName);
        }
        const sizes: Record<string, number> = {};
        for (const name of files) {
          const item = bundle[name];
          if (!item || lobby.has(name)) continue;
          const data = item.type === "chunk" ? item.code : item.source;
          sizes[path.basename(name)] = /\.(js|css)$/.test(name)
            ? gzipSync(data).byteLength
            : Buffer.byteLength(data);
        }
        const data = JSON.stringify(sizes).replaceAll("<", "\\u003c");
        html.source = Buffer.from(html.source)
          .toString()
          .replace(
            "</body>",
            () =>
              `<script id="startup-sizes" type="application/json">${data}</script>\n  </body>`,
          );
      },
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // Vitest runs Vite in serve mode, where mkcert would fetch its binary from the
  // unauthenticated GitHub API and hit rate limits on shared CI runners.
  plugins: [
    react(),
    tailwindcss(),
    startupSizes(),
    serviceWorker(),
    ...(process.env.VITEST ? [] : [mkcert()]),
  ],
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
