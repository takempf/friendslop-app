// @vitest-environment happy-dom
import type { WebGLRenderTarget } from "three";
import { expect, it } from "vitest";
import { gameConfig } from "@/config";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { resolveResolution } from "@/hooks/useRenderResolution";
import { CRTRenderer } from "./CRTRenderer";

it("keeps the scene and post targets pixel-for-pixel with a high-density canvas", async () => {
  const mount = await createPhysicsScene();
  const crtEnabled = gameConfig.crtEnabled;
  const render = async (sceneHeight: 640 | "native", crt: boolean) => {
    gameConfig.crtEnabled = crt;
    const resolution = resolveResolution(
      { sceneHeight, crtEnabled: crt, renderHeight: 1280 },
      1600,
      1000,
      2.5,
    );
    const { gl, advance } = await mount(
      <CRTRenderer
        sceneHeight={resolution.sceneHeight}
        scanlines={resolution.outputHeight / 6}
      />,
    );
    gl.domElement.width = Math.floor(1600 * resolution.dpr);
    gl.domElement.height = Math.floor(1000 * resolution.dpr);
    const passes: number[][] = [];
    gl.setRenderTarget = (target: WebGLRenderTarget | null) => {
      const { width, height } = target ?? gl.domElement;
      passes.push([width, height]);
    };
    advance(0.02);
    return passes;
  };
  try {
    expect(await render(640, true)).toEqual([
      [1024, 640],
      [1024, 640],
      [2048, 1280],
    ]);
    expect(await render("native", true)).toEqual([
      [4000, 2500],
      [4000, 2500],
      [4000, 2500],
    ]);
    expect(await render("native", false)).toEqual([
      [4000, 2500],
      [4000, 2500],
    ]);
    expect(await render(640, false)).toEqual([
      [1024, 640],
      [1024, 640],
    ]);
  } finally {
    gameConfig.crtEnabled = crtEnabled;
  }
});
