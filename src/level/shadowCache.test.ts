import {
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { expect, it, vi } from "vitest";
import { cacheDaylightShadows } from "./shadowCache";

function setup(scene = new Scene()) {
  const light = new DirectionalLight();
  const camera = new PerspectiveCamera();
  const parent = new Group();
  const caster = new Mesh(undefined, new MeshBasicMaterial());
  caster.castShadow = true;
  parent.add(caster);
  scene.add(light, parent, camera);
  light.position.set(20, 50, 25);
  const { shadow } = light;
  shadow.camera.left = -26;
  shadow.camera.right = 26;
  shadow.mapSize.set(2048, 2048);
  const previous = scene.onBeforeRender;
  const cleanup = cacheDaylightShadows(scene, light);

  // Follow the renderer's order, including the matrix update only on a draw.
  function frame() {
    scene.updateMatrixWorld();
    scene.onBeforeRender(
      {} as WebGLRenderer,
      scene,
      camera,
      caster.geometry,
      caster.material,
      parent,
    );
    if (!shadow.needsUpdate) return false;
    shadow.map ??= new WebGLRenderTarget(1, 1);
    shadow.updateMatrices(light);
    shadow.needsUpdate = false;
    return true;
  }
  return { frame, scene, camera, parent, caster, light, previous, cleanup };
}

it.each(["before", "after"])(
  "keeps profiling and shadow reuse independent when the overlay loads %s the cache",
  (order) => {
    // r3f-perf installs this accessor on Scene.prototype. Every read returns
    // a new dispatcher that looks up the current callback when invoked.
    class ProfiledScene extends Scene {}
    const scene = new ProfiledScene();
    const begin = vi.fn();
    type Hook = Scene["onBeforeRender"];
    let callback: Hook | undefined;
    function enableOverlay() {
      Object.defineProperty(ProfiledScene.prototype, "onBeforeRender", {
        get:
          () =>
          (...args: Parameters<Hook>) => {
            begin();
            callback?.(...args);
          },
        set: (hook: Hook) => {
          callback = hook;
        },
      });
    }

    if (order === "before") enableOverlay();
    const originalUpdate = scene.updateMatrixWorld;
    const { frame, light, caster, cleanup } = setup(scene);
    if (order === "after") enableOverlay();
    expect(frame()).toBe(true);
    expect(frame()).toBe(false);
    expect(begin).toHaveBeenCalledTimes(2);
    cleanup();
    expect(scene.updateMatrixWorld).toBe(originalUpdate);

    // Changing shadow quality reinstalls the cache while profiling is active.
    const detach = cacheDaylightShadows(scene, light);
    expect(frame()).toBe(true);
    expect(frame()).toBe(false);
    caster.position.y += 1;
    expect(frame()).toBe(true);
    detach();
    frame();
    expect(begin).toHaveBeenCalledTimes(6);
    expect(light.shadow.autoUpdate).toBe(true);
  },
);

it("reuses the sun map until the light moves half a texel from its last draw", () => {
  const { frame, scene, camera, light, previous, cleanup } = setup();
  expect(light.shadow.autoUpdate).toBe(false);
  expect(frame()).toBe(true);
  camera.position.z += 10;
  light.position.x += 0.01;
  expect(frame()).toBe(false);
  light.position.x += 0.01;
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
  cleanup();
  expect(scene.onBeforeRender).toBe(previous);
  expect(light.shadow.autoUpdate).toBe(true);
});

it("refreshes immediately for moving, hidden, reappearing or removed casters", () => {
  const { frame, parent, caster } = setup();
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
  parent.position.x += 0.001;
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
  parent.visible = false;
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
  parent.visible = true;
  expect(frame()).toBe(true);
  caster.removeFromParent();
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
});
