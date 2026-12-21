import { createRoot, unmountComponentAtNode } from "@react-three/fiber";
import { createElement, useEffect } from "react";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { expect, vi } from "vitest";
import { CRTRenderer } from "@/engine/rendering/postprocessing/CRTRenderer";

// Use the real presentation path so timings include scene depth, the
// reduced dust layer, upsampling and the selected display filters.
export async function impactPipeline(
  gl: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
) {
  const canvas = gl.domElement;
  const { width, height } = canvas;
  const root = createRoot(canvas);
  await root.configure({
    gl,
    scene,
    camera,
    frameloop: "never",
    size: { width, height, top: 0, left: 0 },
  });
  let ready = false;
  function Frame() {
    useEffect(() => {
      ready = true;
    }, []);
    return createElement(CRTRenderer, { sceneHeight: height });
  }
  const store = root.render(createElement(Frame));
  await vi.waitFor(() => expect(ready).toBe(true));
  const state = store.getState();
  expect(state.scene).toBe(scene);
  let time = 0;
  return {
    draw: () => state.advance((time += 1 / 120), false),
    dispose: () =>
      new Promise<void>((done) => unmountComponentAtNode(canvas, () => done())),
  };
}
