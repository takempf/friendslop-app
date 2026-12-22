import { Mesh, Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";
import { cmpParts } from "./cmp";
import { automaticRig } from "./automaticRig";
import { WEAPONS } from "@/gameplay/equipment/weapons";

it("keeps the Vesper grip hollow and the trigger guard and stock open", () => {
  const parts = cmpParts();
  const housing = new Mesh(parts.body);
  const ray = new Raycaster();
  for (const z of [-0.061, 0.101]) {
    ray.set(new Vector3(-0.08, -0.051, z), new Vector3(1, 0, 0));
    expect(ray.intersectObject(housing)).toHaveLength(0);
  }
  // Probe the tilted channel from below, near the edges of the magazine.
  for (const x of [-0.012, 0, 0.012]) {
    for (const z of [-0.017, 0.017]) {
      ray.set(
        new Vector3(x, -0.2, 0.051 + z),
        new Vector3(0, 1, -0.355).normalize(),
      );
      expect(ray.intersectObject(housing)[0].point.y).toBeGreaterThan(-0.003);
    }
  }
  // The neck below the frame is narrower than the palm swell.
  const width = (y: number) => {
    ray.set(new Vector3(0.07, y, -0.02 - y * 0.355), new Vector3(-1, 0, 0));
    return ray.intersectObject(housing)[0].point.x;
  };
  expect(width(-0.107)).toBeGreaterThan(width(-0.052) + 0.002);
});

it("keeps the crowned cover and the finish on both game meshes", () => {
  const parts = cmpParts();
  const ray = new Raycaster();
  // Sample one cross-section between the pairs of cover screws.
  for (const geometry of [parts.body, parts.distant]) {
    const cover = new Mesh(geometry);
    const samples = [-0.012, 0, 0.012].map((x) => {
      ray.set(new Vector3(x, 0.08, 0.06), new Vector3(0, -1, 0));
      return ray.intersectObject(cover)[0];
    });
    for (const edge of [samples[0], samples[2]]) {
      expect(samples[1].point.y - edge.point.y).toBeGreaterThan(0.001);
      expect(samples[1].uv!.distanceTo(edge.uv!)).toBeGreaterThan(0);
    }
  }

  // Read across one finish. Polish and relief vary within the same metal.
  const { data, width } = parts.finish.image;
  const channel = (offset: number) =>
    new Set(Array.from({ length: width }, (_, i) => data![4 * i + offset]));
  expect(channel(0).size).toBeGreaterThan(1);
  expect(channel(1).size).toBeGreaterThan(1);
  expect(channel(2).size).toBe(1);
});

it("keeps a single distant batch and four close meshes within their budgets", () => {
  const parts = cmpParts();
  const rig = automaticRig(parts);
  const eye = new Vector3();
  function measure(distance: number, held = false) {
    rig.update(eye.setZ(distance), held, 1, -1);
    let triangles = 0,
      draws = 0;
    for (const mesh of rig.pieces) {
      if (!mesh.visible) continue;
      draws++;
      triangles += mesh.geometry.index!.count / 3;
    }
    return { draws, triangles };
  }
  const close = measure(1);
  expect(close.draws).toBe(4);
  expect(close.triangles).toBeLessThan(20_000);
  expect(measure(6.5)).toEqual(close);
  const far = measure(9);
  expect(far.draws).toBe(1);
  expect(far.triangles).toBeLessThan(4_000);
  expect(measure(6.5)).toEqual(far);
  expect(measure(9, true)).toEqual(close);
  for (const geometry of [
    parts.body,
    parts.bolt,
    parts.magazine,
    parts.trigger,
    parts.distant,
  ]) {
    const { normal, position, uv } = geometry.attributes;
    const point = new Vector3();
    let valid = true;
    for (let i = 0; i < position.count; i++) {
      valid &&=
        Math.abs(point.fromBufferAttribute(normal, i).length() - 1) < 0.01 &&
        Number.isFinite(point.fromBufferAttribute(position, i).lengthSq()) &&
        uv.getX(i) > 0 &&
        uv.getX(i) < 1 &&
        uv.getY(i) > 0 &&
        uv.getY(i) < 1;
    }
    expect(valid).toBe(true);
    geometry.computeBoundingBox();
    if (geometry === parts.distant || geometry === parts.body)
      expect(geometry.boundingBox!.min.z).toBeCloseTo(
        WEAPONS.cmp150.muzzleZ,
        5,
      );
  }
  rig.dispose();
});
