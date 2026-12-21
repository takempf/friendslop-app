import { expect, test, vi } from "vitest";
import {
  BackSide,
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshDepthMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { cacheDaylightShadows } from "@/world/summit/lighting/shadowCache";
import { offscreen } from "./native";

test("cached walls and live casters produce the same shadow as a single depth pass", async () => {
  const size = 128;
  const { gl, canvas } = await offscreen(size, size);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(size, size, false);
  renderer.shadowMap.enabled = true;
  const camera = new OrthographicCamera(-4, 4, 4, -4, 0.1, 30);
  camera.position.set(0, 10, 0);
  camera.lookAt(0, 0, 0);
  const scene = new Scene();
  const sun = new DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.position.set(4, 8, 3);
  sun.shadow.mapSize.set(256, 256);
  const box = new BoxGeometry();
  const paint = new MeshLambertMaterial();
  const ground = new Mesh(box, paint);
  ground.scale.set(10, 0.2, 10);
  ground.receiveShadow = true;
  const pillar = new Mesh(box, paint);
  pillar.castShadow = true;
  pillar.scale.y = 2;
  pillar.position.set(-1, 1, 0);
  const moving = new Mesh(box, paint);
  moving.castShadow = true;
  moving.position.set(2, 1, 0);
  scene.add(sun, sun.target, ground, pillar, moving);
  const building = new Scene();
  const depth = new MeshDepthMaterial({ side: BackSide, colorWrite: false });
  const fixed = new Mesh(box, depth);
  fixed.position.copy(pillar.position);
  fixed.scale.copy(pillar.scale);
  building.add(fixed);
  let uploads = 0;
  fixed.onBeforeRender = () => {
    uploads++;
  };
  function frame() {
    renderer.render(scene, camera);
    const pixels = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    expect(gl.getError()).toBe(gl.NO_ERROR);
    return pixels;
  }
  // Use the same light matrices and shadow bias in both comparisons.
  const detach = cacheDaylightShadows(scene, sun);
  const reference = frame();
  pillar.castShadow = false;
  moving.position.z = 2;
  const missing = frame();
  pillar.castShadow = true;
  const moved = frame();
  expect(missing.some((v, i) => v !== moved[i])).toBe(true);
  expect(reference.some((v, i) => v !== moved[i])).toBe(true);
  detach();
  moving.position.z = 0;
  pillar.castShadow = false;
  const cleanup = cacheDaylightShadows(scene, sun, {
    renderer,
    casters: building,
  });
  try {
    expect(frame().every((v, i) => v === reference[i])).toBe(true);
    moving.position.z = 2;
    expect(frame().every((v, i) => v === moved[i])).toBe(true);
    expect(uploads).toBe(1);
    sun.position.x += 1;
    frame();
    expect(uploads).toBe(2);
  } finally {
    cleanup();
    box.dispose();
    paint.dispose();
    depth.dispose();
    sun.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
