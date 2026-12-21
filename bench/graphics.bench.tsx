import { createRoot, unmountComponentAtNode } from "@react-three/fiber";
import { useEffect } from "react";
import {
  Color,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  WebGLRenderer,
} from "three";
import { expect, test, vi } from "vitest";
import { gameConfig } from "@/config";
import {
  GRAPHICS_DEFAULTS,
  graphicsSnapshot,
  type GraphicsSettings,
} from "@/engine/rendering/settings";
import { CRTRenderer } from "@/engine/rendering/postprocessing/CRTRenderer";
import { offscreen } from "./native";

test("presentation keeps the CRT fixed to output pixels while the scene and AA change", async () => {
  const size = 96;
  const { gl, canvas } = await offscreen(size, size);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.debug.onShaderError = (context, program, vs, fs) => {
    throw Error(
      [
        context.getProgramInfoLog(program),
        context.getShaderInfoLog(vs),
        context.getShaderInfoLog(fs),
      ].join("\n"),
    );
  };
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    gl: renderer,
    size: { width: size, height: size, top: 0, left: 0 },
  });
  const previous = graphicsSnapshot(gameConfig);
  const edge = new Mesh(
    new PlaneGeometry(3, 3),
    new MeshBasicMaterial({ color: 0xffffff }),
  );
  edge.rotation.z = 0.42;
  let time = 0;
  async function frame(
    height: number,
    settings: Partial<GraphicsSettings>,
    diagonal = false,
  ) {
    Object.assign(
      gameConfig,
      GRAPHICS_DEFAULTS,
      {
        ambientOcclusion: false,
        sharpness: 0,
        antiAliasing: "off",
        crtBloom: 0,
        crtVignette: 0,
        crtRgbShift: 0,
      },
      settings,
    );
    let ready = false;
    function Ready() {
      useEffect(() => {
        ready = true;
      }, []);
      return null;
    }
    const store = root.render(
      <>
        <CRTRenderer key={gameConfig.antiAliasing} sceneHeight={height} />
        <Ready />
      </>,
    );
    await vi.waitFor(() => expect(ready).toBe(true));
    const { scene, advance } = store.getState();
    scene.background = new Color(0.18, 0.18, 0.18);
    if (diagonal) scene.add(edge);
    else edge.removeFromParent();
    advance((time += 1 / 120), false);
    const data = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, data);
    expect(gl.getError()).toBe(gl.NO_ERROR);
    return data;
  }
  try {
    const clean = await frame(48, {});
    expect(clean[0]).toBeGreaterThan(50);
    expect(clean[0]).toBe(clean[1]);
    expect(clean[0]).toBe(clean[size * 4]);
    const mask = {
      crtEnabled: true,
      crtMaskStyle: "aperture",
      crtScanlines: 0.6,
      crtMaskStrength: 0.6,
    } as const;
    const crt = await frame(48, mask);
    expect(crt[0]).toBeGreaterThan(crt[1]);
    expect(crt[5]).toBeGreaterThan(crt[4]);
    expect(crt[10]).toBeGreaterThan(crt[8]);
    expect(crt[0]).toBeLessThan(crt[size * 4]);
    expect(crt[0]).toBe(crt[size * 4 * 3]);
    expect(crt.every((v, i) => v === crt[i % (size * 4 * 3)])).toBe(true);
    const resized = await frame(72, mask);
    expect(resized.every((v, i) => v === crt[i])).toBe(true);
    const slot = await frame(72, { ...mask, crtMaskStyle: "slot" });
    expect(slot[0]).toBeLessThan(slot[12]);

    const nearest = await frame(48, { smoothing: "nearest" }, true);
    const linear = await frame(48, { smoothing: "linear" }, true);
    const cubic = await frame(48, { smoothing: "bicubic" }, true);
    expect(linear.some((v, i) => v !== nearest[i])).toBe(true);
    expect(cubic.some((v, i) => v !== linear[i])).toBe(true);
    const raw = await frame(size, {}, true);
    for (const antiAliasing of ["fxaa", "msaa2", "hybrid", "msaa4"] as const) {
      const aa = await frame(size, { antiAliasing }, true);
      expect(
        aa.some((v, i) => v !== raw[i]),
        antiAliasing,
      ).toBe(true);
    }
  } finally {
    Object.assign(gameConfig, previous);
    edge.geometry.dispose();
    edge.material.dispose();
    await new Promise<void>((done) =>
      unmountComponentAtNode(canvas, () => done()),
    );
    gl.destroy();
    vi.restoreAllMocks();
  }
});
