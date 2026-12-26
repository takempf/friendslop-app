// @vitest-environment happy-dom
import { Euler, type WebGLRenderTarget } from "three";
import { expect, it, vi } from "vitest";
import { gameConfig } from "@/config";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { resolveResolution } from "@/engine/rendering/useRenderResolution";
import { displayCamera, ViewImpulse } from "../displayCamera";
import { CRTRenderer, DirectRenderer } from "./CRTRenderer";

it("keeps the scene and post targets pixel-for-pixel with a high-density canvas", async () => {
  const mount = await createPhysicsScene();
  const { crtEnabled, ambientOcclusion, ditherEnabled, sharpness } = gameConfig;
  gameConfig.sharpness = 0;
  const render = async (
    sceneHeight: 640 | "native",
    crt: boolean,
    ao = true,
  ) => {
    gameConfig.crtEnabled = crt;
    gameConfig.ditherEnabled = true;
    gameConfig.ambientOcclusion = ao;
    const resolution = resolveResolution(
      { sceneHeight, crtEnabled: crt, renderHeight: 1280 },
      1600,
      1000,
      2.5,
    );
    const { gl, advance } = await mount(
      <CRTRenderer key={String(ao)} sceneHeight={resolution.sceneHeight} />,
    );
    gl.domElement.width = Math.floor(1600 * resolution.dpr);
    gl.domElement.height = Math.floor(1000 * resolution.dpr);
    const passes: number[][] = [];
    gl.setRenderTarget = (target: WebGLRenderTarget | null) => {
      if (!passes.length) expect(!!target?.depthTexture).toBe(ao);
      const { width, height } = target ?? gl.domElement;
      passes.push([width, height]);
    };
    advance(0.02);
    return passes;
  };
  try {
    expect(await render(640, true)).toEqual([
      [1024, 640],
      [512, 320],
      [512, 320],
      [1024, 640],
      [2048, 1280],
    ]);
    expect(await render("native", true)).toEqual([
      [4000, 2500],
      [1024, 640],
      [1024, 640],
      [4000, 2500],
      [4000, 2500],
    ]);
    expect(await render("native", false)).toEqual([
      [4000, 2500],
      [1024, 640],
      [1024, 640],
      [4000, 2500],
    ]);
    expect(await render(640, false, false)).toEqual([
      [1024, 640],
      [1024, 640],
      [4000, 2500],
    ]);
  } finally {
    Object.assign(gameConfig, {
      crtEnabled,
      ambientOcclusion,
      ditherEnabled,
      sharpness,
    });
  }
});

it.each([true, false])(
  "draws the local view once with postprocessing set to %s",
  async (post) => {
    const mount = await createPhysicsScene();
    const { gl, camera, scene, advance } = await mount(
      post ? <CRTRenderer sceneHeight={600} /> : <DirectRenderer />,
    );
    gl.setRenderTarget = vi.fn();
    const impulse = new ViewImpulse();
    impulse.present(camera, new Euler(0.02, 0, -0.005));
    const view = displayCamera(camera);
    expect(view).not.toBe(camera);
    advance(0.02);
    impulse.clear();
    advance(0.04);
    const draws = vi.mocked(gl.render).mock.calls.filter(([s]) => s === scene);
    expect(draws).toHaveLength(2);
    expect(draws[0][1]).toBe(view);
    expect(draws[1][1]).toBe(camera);
  },
);
