import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { transformWithOxc, type Plugin } from "vite";

// List a finished build in the service worker, including public files that
// never pass through the bundle. Paths are relative to the deployed folder.
export async function writeWorker(out: string) {
  const files: Record<string, string> = {};
  const names = readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) =>
      path
        .relative(out, path.join(item.parentPath, item.name))
        .replaceAll(path.sep, "/"),
    )
    .filter((name) => name !== "sw.js" && !name.endsWith(".md"))
    .sort();
  for (const name of names) {
    const hash = createHash("sha256")
      .update(readFileSync(path.join(out, name)))
      .digest("base64");
    files[name === "index.html" ? "" : name] = `sha256-${hash}`;
  }
  const source = path.resolve(import.meta.dirname, "sw.ts");
  const { code } = await transformWithOxc(readFileSync(source, "utf8"), source);
  const list = JSON.stringify(files);
  const version = createHash("sha256")
    .update(list)
    .update(code)
    .digest("hex")
    .slice(0, 12);
  writeFileSync(
    path.join(out, "sw.js"),
    `const VERSION = "${version}";\nconst FILES = ${list};\n${code}`,
  );
}

export function serviceWorker(): Plugin {
  let out: string;
  return {
    name: "service-worker",
    apply: "build",
    configResolved(config) {
      out = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: "post",
      sequential: true,
      async handler(error) {
        if (!error) await writeWorker(out);
      },
    },
  };
}
