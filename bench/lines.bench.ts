import { expect, test, vi } from "vitest";
import {
  AmbientLight,
  DirectionalLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { COURT } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import {
  panelBanks,
  panelPitch,
  rangeBase,
  rangePanel,
} from "@/world/summit/fixtures/fixtures";
import { batchRoom } from "@/world/summit/architecture/geometry";
import { rooms } from "@/world/summit/layout";
import { makePalette } from "@/world/summit/materials/materials";
import { offscreen } from "./native";

test("each form tie has a dark socket and a view-dependent metal highlight", async () => {
  const n = 128;
  const { gl, canvas } = await offscreen(n, n);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(n, n, false);
  // A 64 mm field at half a metre gives two pixels per millimetre.
  const camera = new PerspectiveCamera(
    (2 * Math.atan(0.064) * 180) / Math.PI,
    1,
  );
  const scene = new Scene();
  const palette = makePalette();
  const batches = batchRoom(rooms.find((r) => r.zone === "range")!);
  const wall = batches.find((b) => b.finish === "concrete")!;
  scene.add(
    new Mesh(wall.geometry, palette.materials.concrete),
    new AmbientLight(0xffffff, 2),
  );
  const pixel = new Uint8Array(4);
  function sample(mm: number) {
    gl.readPixels(64, 64 + 2 * mm, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[0];
  }
  try {
    const x = RANGE.x - RANGE.halfWidth + 0.2;
    for (const u of [-0.34, 0.34])
      for (const v of [-0.32, 0.32]) {
        const y = rangeBase + rangePanel + v;
        const z = RANGE.entrance - rangePanel + u;
        camera.position.set(x + 0.5, y, z);
        camera.lookAt(x, y, z);
        renderer.render(scene, camera);
        const face = sample(10);
        expect(sample(0)).toBeLessThan(face);
        expect(face).toBeLessThan(sample(30));
        expect(sample(15)).toBeGreaterThan(sample(-15) + 30);
        camera.position.set(x + 0.4, y - 0.3, z);
        camera.lookAt(x, y, z);
        renderer.render(scene, camera);
        expect(sample(10)).toBeGreaterThan(face + 15);
      }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    batches.forEach(({ geometry }) => geometry.dispose());
    palette.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});

test("ceiling seams survive subpixel motion and distant flutes lose contrast", async () => {
  const { gl, canvas } = await offscreen(128, 128);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  const camera = new PerspectiveCamera(90, 1);
  const scene = new Scene();
  const palette = makePalette();
  const room = rooms.find((r) => r.zone === "court")!;
  const batches = batchRoom(room);
  function show(finish: "cool" | "concrete") {
    scene.clear();
    scene.add(
      new Mesh(
        batches.find((b) => b.finish === finish)!.geometry,
        palette.material(room.zone, finish),
      ),
    );
  }
  function read(x: number, y: number, w: number, h: number) {
    const pixels = new Uint8Array(4 * w * h);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return [...pixels.filter((_, i) => i % 4 === 0)];
  }
  try {
    show("cool");
    // The 45 mm gap spans 0.36 pixels at eight metres here. Pan by
    // eighths of a pixel, across both seams of a four-way intersection.
    const [cx, y, cz] = room.diffusers[0].center;
    // Odd panel counts put the centre of the tray inside a panel. Aim
    // at the nearest joint in each axis, regardless of the tray size.
    const { columns, rows } = panelBanks.court;
    const x = cx + ((columns % 2) * panelPitch) / 2;
    const z = cz + ((rows % 2) * panelPitch) / 2;
    camera.rotation.x = Math.PI / 2;
    const coverage = [];
    for (let i = 0; i <= 8; i++) {
      camera.position.set(x + i / 64, y - 8, z + i / 64);
      renderer.render(scene, camera);
      for (const strip of [read(60, 70, 8, 1), read(70, 60, 1, 8)]) {
        const white = Math.max(...strip);
        coverage.push(strip.reduce((sum, c) => sum + white - c, 0));
      }
    }
    expect(Math.min(...coverage)).toBeGreaterThan(15);
    expect(Math.max(...coverage)).toBeLessThan(1.5 * Math.min(...coverage));

    show("concrete");
    scene.add(new AmbientLight(0xffffff, 2));
    camera.rotation.set(0, -Math.PI / 2, 0);
    function contrast(distance: number) {
      camera.position.set(COURT.x + COURT.halfLength - distance, 7.6, COURT.z);
      renderer.render(scene, camera);
      const strip = read(50, 64, 28, 1);
      return Math.max(...strip) - Math.min(...strip);
    }
    // Once a rib fits inside a pixel it should merge into the concrete.
    expect(contrast(1)).toBeGreaterThan(18);
    expect(contrast(12)).toBeLessThan(12);

    // Swapping the light should illuminate opposite slopes of each rib.
    // A painted stripe alone would keep the same bright and dark sides.
    const light = new DirectionalLight(0xffffff, 2);
    scene.add(light);
    camera.position.x = COURT.x + COURT.halfLength - 1;
    function sideLight(side: number) {
      light.position.set(-1, 0, side);
      renderer.render(scene, camera);
      return read(50, 64, 28, 1);
    }
    const left = sideLight(-1);
    const change = sideLight(1).map((value, i) => value - left[i]);
    expect(Math.min(...change)).toBeLessThan(-15);
    expect(Math.max(...change)).toBeGreaterThan(15);
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    for (const { geometry } of batches) geometry.dispose();
    palette.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
