import { expect, test, vi } from "vitest";
import {
  AmbientLight,
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  RectAreaLight,
  Scene,
  UniformsLib,
  WebGLRenderer,
} from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { bakeSpill } from "@/world/summit/lighting/lighting";
import { makePalette } from "@/world/summit/materials/materials";
import { createBackboardDisplay } from "@/games/basketball/hoop/backboard";
import {
  BACKBOARD_SQUARE_HEIGHT,
  BACKBOARD_SQUARE_STROKE,
  BACKBOARD_SQUARE_WIDTH,
  BOARD_HEIGHT,
  BOARD_THICKNESS,
  BOARD_WIDTH,
  BOARD_Y,
  RIM_Y,
} from "@/constants/basketball";
import { offscreen } from "./native";

test("the LED pixels show separate impacts and a score fills the face from the rim out", async () => {
  const { gl, canvas } = await offscreen(400, 240);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  const camera = new OrthographicCamera(-1, 1, 0.6, -0.6, 0.01, 2);
  camera.position.z = -1;
  camera.lookAt(0, 0, 0);
  const scene = new Scene();
  const display = createBackboardDisplay();
  const spill = new RectAreaLight();
  const board = new Mesh(
    new BoxGeometry(BOARD_WIDTH, BOARD_HEIGHT, BOARD_THICKNESS),
    new MeshStandardMaterial({ color: "#262930", roughness: 0.86 }),
  );
  board.material.onBeforeCompile = display.compile;
  scene.add(board, new AmbientLight(0xffffff, 1));
  function draw(dt: number, night = 0) {
    display.update(dt, spill, night);
    renderer.render(scene, camera);
  }
  // The camera looks along +Z. Sample several lenses in board-local metres.
  const pixels = new Uint8Array(16 * 16 * 4);
  function red(x: number, y = 0) {
    gl.readPixels(
      Math.floor(200 - 200 * x),
      Math.floor(120 + 200 * y),
      1,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels,
    );
    return pixels[0];
  }
  function peak(x: number, y: number, channel = 0) {
    gl.readPixels(
      Math.round(192 - 200 * x),
      Math.round(112 + 200 * y),
      16,
      16,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels,
    );
    return Math.max(...pixels.filter((_, i) => i % 4 === channel));
  }
  try {
    const goal = RIM_Y - BOARD_Y;
    draw(0);
    // The paint straddles two missing cells. At rest these should look
    // exactly like the bare diffuser halfway between two intact lenses.
    const y = goal + BACKBOARD_SQUARE_HEIGHT / 2;
    const dx = (BACKBOARD_SQUARE_WIDTH - BACKBOARD_SQUARE_STROKE) / 13;
    const dy = (BACKBOARD_SQUARE_HEIGHT - BACKBOARD_SQUARE_STROKE) / 10;
    const row = y + dy / 2;
    const diffuser = red(dx / 2, row);
    for (const side of [-1, 1]) {
      expect(red(side * 6 * dx, row)).toBe(diffuser);
      expect(red(side * 7 * dx, row)).toBe(diffuser);
      expect(red(side * 8 * dx, row)).toBeGreaterThan(diffuser);
    }
    const dark = peak(0, goal);
    expect(dark).toBeLessThan(90);
    display.hit(-0.5, 0.2, 2);
    display.hit(0.5, 0.2, 8);
    draw(0.05);
    expect(peak(-0.5, 0.2)).toBeGreaterThan(peak(-0.5, 0.2, 2) + 80);
    expect(peak(0.5, 0.2, 2)).toBeGreaterThan(peak(0.5, 0.2) + 80);
    expect(peak(0, 0.2)).toBeLessThan(90);
    draw(1);
    expect(peak(-0.5, 0.2)).toBeLessThan(90);

    display.score(2);
    draw(0.12);
    expect(peak(0, goal)).toBeGreaterThan(200);
    expect(peak(0, 0)).toBeLessThan(90);
    draw(0.2);
    expect(peak(0, 0)).toBeGreaterThan(200);
    expect(peak(0.8, 0.42)).toBeLessThan(90);
    draw(0.5);
    for (const x of [-0.8, 0.8]) expect(peak(x, 0.42)).toBeGreaterThan(200);
    // All four sides have the same two-cell gap, bounded by lit LEDs
    // inside and outside the square. Only diffuse glow reaches the gap.
    for (const side of [-1, 1]) {
      for (const offset of [-1.5, -0.5, 0.5, 1.5]) {
        const horizontal = red(side * (6.5 + offset) * dx, row);
        const vertical = red(0, y + side * (5 + offset) * dy);
        for (const value of [horizontal, vertical]) {
          if (Math.abs(offset) < 1) expect(value).toBeLessThan(100);
          else expect(value).toBeGreaterThan(200);
        }
      }
    }
    draw(1.3);
    expect(peak(0, goal)).toBeGreaterThan(dark);
    expect(peak(0, goal)).toBeLessThan(200);
    draw(0.5);
    expect(peak(0, goal)).toBe(dark);

    // Count dark rows above the paint, measured from the bottom centre LED.
    const cellY = (row: number) => y + (row - 6.5) * dy;
    const darkRows = () =>
      Array.from({ length: 10 }, (_, i) => i + 13).filter(
        (i) => red(0, cellY(i)) < 90,
      );
    const unlit = red(0, cellY(17));
    for (const points of [2, 3] as const) {
      display.score(2, points);
      draw(1.3, points === 3 ? 1 : 0);
      // The same radius of 20 cells reaches both (±12, 16) and (0, 20).
      for (const col of [-12, 12])
        expect(red(col * dx, cellY(16))).toBeLessThan(90);
      expect(darkRows()).toEqual([16, 20]);
      draw(0.05);
      expect(darkRows()).toEqual(points === 2 ? [17, 21] : [13, 17, 21]);
      expect(red(0, cellY(17))).toBe(unlit);
      draw(0.05);
      expect(darkRows()).toEqual(points === 2 ? [18, 22] : [14, 18, 22]);
    }
    // A reset must restore the LEDs for ordinary impacts.
    display.clear();
    display.hit(0, cellY(18), 2);
    draw(0.05);
    expect(red(0, cellY(18))).toBeGreaterThan(200);
    draw(1);

    // Look between the outer lenses and then just beyond the screen on the housing.
    const gap = 0.7875,
      edge = 0.8975;
    const off = red(edge);
    display.hit(0.8075, 0, 2);
    draw(0.05);
    const dayGap = red(gap),
      dayEdge = red(edge);
    expect(dayGap).toBeGreaterThan(dark);
    expect(dayEdge).toBeGreaterThan(off);
    draw(0, 1);
    expect(red(gap)).toBeGreaterThan(dayGap);
    expect(red(edge)).toBeGreaterThan(dayEdge);
    expect(red(-edge)).toBe(off);
    draw(1, 1);
    expect(red(edge)).toBe(off);
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    board.geometry.dispose();
    board.material.dispose();
    spill.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});

test("the backboard casts a short color spill onto the metal behind it", async () => {
  const { gl, canvas } = await offscreen(64, 64);
  RectAreaLightUniformsLib.init();
  expect(UniformsLib).toHaveProperty("LTC_FLOAT_1");
  const renderer = new WebGLRenderer({ canvas, context: gl });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  camera.position.z = -1;
  camera.lookAt(0, 0, 0);
  const scene = new Scene();
  const palette = makePalette();
  const support = new Mesh(
    new BoxGeometry(0.2, 0.2, 0.2),
    palette.materials.steel,
  );
  bakeSpill(support.geometry, "court");
  const lamp = new RectAreaLight(0xffffff, 0);
  const display = createBackboardDisplay();
  scene.add(lamp, support);
  const pixel = new Uint8Array(4);
  function sample(z: number) {
    support.position.z = z;
    renderer.render(scene, camera);
    gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[0];
  }
  try {
    const off = sample(0.5);
    display.score(2);
    display.update(0.8, lamp, 1);
    expect(sample(0.5)).toBeGreaterThan(off);
    expect(sample(4)).toBe(off);
    display.update(2, lamp, 1);
    expect(sample(0.5)).toBe(off);
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    palette.dispose();
    support.geometry.dispose();
    lamp.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
