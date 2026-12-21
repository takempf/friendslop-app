import { PerspectiveCamera } from "three";
import { expect, it, onTestFinished } from "vitest";
import { plantPines } from "@/world/environment/terrain/pines";
import { createLandscape } from "@/world/environment/terrain/terrain";
import { facilityView } from "./visibility";

it("keeps visible terrain in a single draw and only uploads changes", () => {
  const landscape = createLandscape();
  onTestFinished(() => landscape.dispose());
  const { terrain, forest } = landscape;
  const index = terrain.index!;
  const totalTrees = forest.reduce((n, batch) => n + batch.count, 0);
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  camera.position.set(6, 1.83, 0);
  camera.lookAt(6, 2, 100);
  const view = facilityView(camera);
  landscape.update(camera, view);
  const trees = forest.reduce((n, batch) => n + batch.count, 0);
  expect(trees).toBeGreaterThan(0);
  expect(trees).toBeLessThan(totalTrees);
  const visible = terrain.drawRange.count;
  expect(visible).toBeGreaterThan(0);
  expect(visible).toBeLessThan(index.count);
  const version = index.version;
  const uploads = forest.map((tree) => tree.instanceMatrix.version);
  landscape.update(camera, view);
  expect(index.version).toBe(version);
  expect(forest.map((tree) => tree.instanceMatrix.version)).toEqual(uploads);

  // Hold the frustum fixed to isolate ridge simplification from culling.
  view.distanceScale = 0.25;
  landscape.update(camera, view);
  expect(terrain.drawRange.count).toBeGreaterThan(visible);
  expect(terrain.drawRange.count).toBeLessThan(index.count);
  camera.lookAt(6, 2, -100);
  landscape.update(camera, facilityView(camera));
  expect(index.version).toBeGreaterThan(version + 1);
  expect(
    index.array
      .subarray(0, terrain.drawRange.count)
      .every((i) => i < terrain.attributes.position.count),
  ).toBe(true);
});

it("thins secondary shoots gradually and restores them on optical zoom", () => {
  const pine = plantPines([{ x: 6, y: 0, z: 20, height: 9, near: true }]);
  onTestFinished(() => pine.dispose());
  const [tree] = pine.meshes;
  const full = tree.geometry.index!.count;
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  function detail(z: number) {
    camera.position.set(6, 1.83, z);
    camera.lookAt(6, 2, 20);
    pine.update(camera, facilityView(camera));
    expect(tree.count).toBe(1);
    return tree.geometry.drawRange.count;
  }
  expect(detail(6)).toBe(full);
  const partial = detail(-30);
  expect(partial).toBeLessThan(full);
  const distant = detail(-70);
  expect(distant).toBeLessThan(partial);
  expect(distant).toBeGreaterThan(full * 0.8);
  camera.fov = 14;
  camera.updateProjectionMatrix();
  expect(detail(-70)).toBe(full);
});
