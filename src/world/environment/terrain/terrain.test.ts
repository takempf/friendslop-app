import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { expect, it, onTestFinished } from "vitest";
import { COURT } from "@/constants/basketball";
import { POOL } from "@/constants/lab";
import {
  columns,
  ventStart,
  ventColumns,
  rimStart,
  rimRows,
  basinZ,
  lakeWidth,
  windowX,
  windowZ,
} from "./grid";
import { createLandscape, WATER_Y } from "./terrain";

it("keeps Broken Crescent's cliff, two islands and high rim after resampling", () => {
  const scene = createLandscape();
  const terrain = new Mesh(scene.terrain, new MeshBasicMaterial());
  onTestFinished(() => {
    scene.dispose();
    terrain.material.dispose();
  });
  const { position: p, color } = scene.terrain.attributes;
  expect(windowX).toBe(COURT.x);
  expect(windowZ).toBeCloseTo(COURT.z + COURT.halfWidth);
  expect(color.array.every((v) => v > 0 && Number.isFinite(v))).toBe(true);
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  function surface(x: number, z: number) {
    down.ray.origin.set(x, 300, z);
    const hit = down.intersectObject(terrain)[0];
    expect(hit).toBeDefined();
    return hit.point.y;
  }
  expect(surface(POOL.x, POOL.z)).toBeLessThan(POOL.bottom);
  expect(surface(windowX, windowZ)).toBeCloseTo(-0.54, 1);
  expect(surface(windowX, windowZ + 30)).toBeLessThan(-50);
  expect(surface(windowX, windowZ + 36)).toBeLessThan(WATER_Y);
  // The narrowest crossing is due south at x = -246 in survey space.
  const cross = (z: number) => surface(windowX - 246, windowZ + z);
  expect(cross(174)).toBeGreaterThan(WATER_Y);
  for (let z = 198; z <= 252; z += 6) expect(cross(z)).toBeLessThan(WATER_Y);
  expect(cross(270)).toBeGreaterThan(WATER_Y);
  // The cone has a depressed vent and a higher shoulder on its west side.
  const vent = surface(windowX - 182, windowZ + 412);
  expect(vent).toBeGreaterThan(WATER_Y + 45);
  expect(surface(windowX - 207, windowZ + 412)).toBeGreaterThan(vent + 10);
  // Every open mesh boundary at the lake must be below its surface.
  let highestEdge = -Infinity,
    peak = -Infinity;
  for (const [start, end, stride] of [
    [0, ventStart, columns],
    [ventStart, rimStart, ventColumns],
  ]) {
    for (let i = start; i < end; i++) {
      const col = (i - start) % stride;
      if (
        i < start + stride ||
        i >= end - stride ||
        col === 0 ||
        col === stride - 1
      )
        highestEdge = Math.max(highestEdge, p.getY(i));
      peak = Math.max(peak, p.getY(i));
    }
  }
  let lowestRim = Infinity,
    furthestWater = 0;
  for (let start = rimStart; start < p.count; start += rimRows) {
    highestEdge = Math.max(highestEdge, p.getY(start));
    let ridge = -Infinity;
    for (let i = start; i < start + rimRows; i++) {
      ridge = Math.max(ridge, p.getY(i));
      if (p.getY(i) <= WATER_Y)
        furthestWater = Math.max(
          furthestWater,
          Math.abs(p.getX(i) - windowX),
          Math.abs(p.getZ(i) - basinZ),
        );
    }
    lowestRim = Math.min(lowestRim, ridge);
  }
  expect(highestEdge).toBeLessThan(WATER_Y);
  expect(furthestWater + 28).toBeLessThan(lakeWidth / 2);
  expect(peak - WATER_Y).toBeCloseTo(107, 0);
  expect(lowestRim).toBeGreaterThan(peak + 30);
});
