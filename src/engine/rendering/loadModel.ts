import { type BufferGeometry, type Mesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { startup } from "@/engine/startup";

// The lazy scene imports these once. Keep only the geometry so the game can
// supply its own finish maps, reflection probes and instanced materials.
export async function loadModel<N extends string>(url: string, ...names: N[]) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = import.meta.env.VITEST
    ? await loader.parseAsync(await localAsset(url), "")
    : await loader.loadAsync(url, startup?.model(url));
  const parts = {} as Record<N, BufferGeometry>;
  for (const name of names) {
    const mesh = scene.getObjectByName(name) as Mesh | undefined;
    if (!mesh?.isMesh || !mesh.geometry.hasAttribute("color"))
      throw new Error(`Invalid mesh ${name} in ${url}`);
    parts[name] = mesh.geometry;
  }
  return parts;
}

// The CLI suites use the same exported files without a running HTTP server.
async function localAsset(url: string) {
  const { readFile } = await import("node:fs/promises");
  return new Uint8Array(await readFile("." + url)).buffer;
}
