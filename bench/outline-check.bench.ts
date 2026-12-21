import { expect, test, vi } from "vitest";
import {
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { gunModel } from "@/games/firingRange/weapons/gunModels";
import { hammerPivot } from "@/games/firingRange/weapons/falcon";
import { propGeometry } from "@/gameplay/props/models";
import { createSilhouetteOutline } from "@/engine/rendering/silhouetteOutline";
import { offscreen } from "./native";

test("the pickup border surrounds sharp edges without painting parts or foreground objects", async () => {
  const size = 256;
  const { gl, canvas } = await offscreen(size * 2, size * 2);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(size, size, false);
  const scaled = new WebGLRenderTarget(size, size);
  const camera = new PerspectiveCamera(52, 1, 0.01, 10);
  const scene = new Scene();
  const outline = createSilhouetteOutline();
  const red = new MeshBasicMaterial({ color: 0xff0000 });
  const blue = new MeshBasicMaterial({ color: 0x0000ff });
  const screen = new Mesh(new PlaneGeometry(0.02, 0.4), blue);
  const gun = gunModel("falcon9");
  const pistol = [
    new Mesh(gun.body, red),
    new Mesh(gun.slide, red),
    new Mesh(gun.hammer, red),
  ];
  pistol[2].position.set(...hammerPivot);
  const plank = new Mesh(propGeometry("plank"), red);
  // Look along the X axis of the models.
  camera.rotation.y = Math.PI / 2;
  screen.rotation.y = camera.rotation.y;
  screen.position.set(0.08, 0, -0.01);
  scene.add(screen, outline.mesh);
  function render() {
    const pixels = new Uint8Array(size * size * 4);
    renderer.render(scene, camera);
    if (renderer.getRenderTarget())
      renderer.readRenderTargetPixels(scaled, 0, 0, size, size, pixels);
    else gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
  try {
    for (const parts of [pistol, [plank]]) {
      if (parts === pistol) camera.position.set(0.45, -0.04, 0);
      else {
        camera.position.set(3, 0, 0);
        renderer.setSize(size * 2, size * 2, false);
        renderer.setRenderTarget(scaled);
      }
      scene.add(...parts);
      outline.clear();
      const base = render();
      for (const part of parts) outline.addMesh(part);
      const selected = render();
      let changed = 0,
        interior = 0,
        white = 0;
      for (let i = 0; i < base.length; i += 4) {
        if (base[i]) interior++;
        if (base[i] || base[i + 2]) {
          if (
            selected[i] !== base[i] ||
            selected[i + 1] ||
            selected[i + 2] !== base[i + 2]
          )
            changed++;
        } else if (
          selected[i] === 255 &&
          selected[i + 1] === 255 &&
          selected[i + 2] === 255
        )
          white++;
      }
      expect(interior).toBeGreaterThan(0);
      expect(changed).toBe(0);
      expect(white).toBeGreaterThan(500);
      scene.remove(...parts);
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    renderer.setRenderTarget(null);
    scaled.dispose();
    outline.dispose();
    for (const part of [...pistol, plank, screen]) part.geometry.dispose();
    red.dispose();
    blue.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
