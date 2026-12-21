import {
  Box3,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { expect, it, vi } from "vitest";
import { cacheDaylightShadows } from "./shadowCache";
import { DAY_MS, Daylight } from "@/world/environment/sky/Daylight";
import { rooms } from "@/world/summit/layout";
import { glazing } from "@/world/summit/architecture/visibility";
import { configureDaylightShadow, daylightDistance } from "./windowLight";

it("fits every window and the full depth of both wings at sun and moon angles", () => {
  const light = new DirectionalLight();
  configureDaylightShadow(light);
  light.target.updateMatrixWorld();
  const sky = new Daylight();
  const envelopes = rooms.map(({ floor, ceiling }) => {
    const box = new Box3().setFromCenterAndSize(
      new Vector3(...floor.center),
      new Vector3(...floor.size),
    );
    box.max.y = ceiling + 0.4;
    return box;
  });
  const uv = new Box3(),
    depth = new Box3();
  for (let hour = 0; hour < 24 * 12; hour++) {
    sky.update((DAY_MS * hour) / 24);
    light.position
      .copy(light.target.position)
      .addScaledVector(sky.lightDirection, daylightDistance);
    light.updateMatrixWorld();
    light.shadow.updateMatrices(light);
    for (const pane of glazing)
      uv.union(pane.clone().applyMatrix4(light.shadow.matrix));
    for (const room of envelopes)
      depth.union(room.clone().applyMatrix4(light.shadow.matrix));
  }
  expect(Math.min(uv.min.x, uv.min.y, depth.min.z)).toBeGreaterThan(0);
  expect(Math.max(uv.max.x, uv.max.y, depth.max.z)).toBeLessThan(1);
});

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

it("redraws a stationary caster when it switches detail level", () => {
  const { frame, caster, cleanup } = setup();
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
  caster.geometry = caster.geometry.clone();
  expect(frame()).toBe(true);
  expect(frame()).toBe(false);
  cleanup();
});

it("ignores transform roundoff while accumulating slow movement from the last draw", () => {
  const { frame, parent, cleanup } = setup();
  expect(frame()).toBe(true);
  parent.position.y = Number.EPSILON;
  expect(frame()).toBe(false);
  parent.position.y = 0.0000006;
  expect(frame()).toBe(false);
  parent.position.y = 0.0000012;
  expect(frame()).toBe(true);
  cleanup();
});

it("adds daylight once to late and shared materials, leaving outdoor shading alone", () => {
  const { frame, scene, cleanup } = setup();
  frame();
  const indoor = new MeshStandardMaterial();
  const outdoor = new MeshLambertMaterial();
  const original = outdoor.onBeforeCompile;
  const first = new Mesh(undefined, [indoor]);
  const second = new Mesh(undefined, indoor);
  scene.add(first, second, new Mesh(undefined, outdoor));
  frame();
  const installed = indoor.onBeforeCompile;
  frame();
  expect(first.receiveShadow && second.receiveShadow).toBe(true);
  expect(indoor.onBeforeCompile).toBe(installed);
  expect(outdoor.onBeforeCompile).toBe(original);
  cleanup();
});
