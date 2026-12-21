import { expect, test, vi } from "vitest";
import {
  AmbientLight,
  Mesh,
  OrthographicCamera,
  RectAreaLight,
  Scene,
  WebGLRenderer,
} from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { createBasketballs } from "@/games/basketball/ball/basketball";
import { BALL_RADIUS } from "@/constants/basketball";
import { metalEnvironment } from "@/world/summit/materials/reflections";
import { offscreen } from "./native";

test("basketball panels, contrasting seams and the mark survive a half turn", async () => {
  const { gl, canvas } = await offscreen(256, 256);
  RectAreaLightUniformsLib.init();
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(256, 256, false);
  const r = BALL_RADIUS;
  const camera = new OrthographicCamera(-r, r, r, -r, 0.01, 2);
  camera.position.z = 1;
  const environment = metalEnvironment();
  const balls = createBasketballs(environment);
  const ball = new Mesh(balls.geometry, balls.cover(0).material);
  const scene = new Scene();
  const lamp = new RectAreaLight(0xffffff, 1, 1, 1);
  lamp.position.set(0, 0.45, 0.5);
  lamp.lookAt(0, 0, 0);
  scene.add(ball, lamp, new AmbientLight(0xffffff, 2));
  const pixels = new Uint8Array(256 * 256 * 4);
  function sample(x: number, y: number) {
    const i = 4 * (256 * Math.floor(128 + 128 * y) + Math.floor(128 + 128 * x));
    return { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] };
  }
  try {
    for (const angle of [0, Math.PI]) {
      ball.rotation.x = angle;
      for (let id = 0; id < 4; id++) {
        ball.material = balls.cover(id).material;
        renderer.render(scene, camera);
        gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const upper = sample(0.45, 0.32);
        const lower = sample(0.45, -0.32);
        const seam = sample(0.3, 0);
        const stem = sample(-0.14, 0.33);
        const notch = sample(-0.3, 0.29);
        const chevron = sample(0.08, 0.36);
        if (id === 0) {
          expect(upper.r).toBeLessThan(90);
          for (const gold of [seam, stem, chevron]) {
            expect(gold.r).toBeGreaterThan(notch.r + 45);
            expect(gold.r).toBeGreaterThan(gold.b + 35);
          }
        } else {
          for (const ink of [seam, stem, chevron])
            expect(ink.r).toBeLessThan(notch.r - 60);
          if (id === 1) {
            expect(upper.r).toBeGreaterThan(upper.b + 15);
            expect(lower.b).toBeGreaterThan(lower.r + 15);
          } else {
            expect(upper.r).toBeGreaterThan(upper.b + 90);
            if (id === 2) expect(lower.b).toBeGreaterThan(160);
            else expect(lower.b).toBeLessThan(80);
          }
        }
      }
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    balls.dispose();
    environment.dispose();
    lamp.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
