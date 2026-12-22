import {
  Mesh,
  NoColorSpace,
  Raycaster,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import { expect, it } from "vitest";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { automaticRig } from "./automaticRig";
import { gunModel, boreY } from "./gunModels";
import { dragonFinish } from "./dragonFinish";

const parts = gunModel("dragon").automatic!;

it("keeps the 2.4 mm maker's stamp upright on the left receiver wall", () => {
  const body = new Mesh(parts.body);
  const ray = new Raycaster();
  const sample = (height: number, across: number) => {
    ray.set(new Vector3(-0.1, height, across), new Vector3(1, 0, 0));
    const hit = ray.intersectObject(body)[0];
    expect(hit.point.x).toBeCloseTo(-0.0207, 5);
    return hit.uv!;
  };
  // The 234 × 24 px impression is rotated clockwise in the packed image.
  const centre = sample(0.0116, 0.036);
  expect(centre.x * 1536).toBeCloseTo(1436);
  expect(centre.y * 1024).toBeCloseTo(832);
  expect((sample(0.014, 0.036).x - centre.x) * 1536).toBeCloseTo(24);
  expect(
    (sample(0.0116, 0.0477).y - sample(0.0116, 0.0243).y) * 1024,
  ).toBeCloseTo(234);
});

it("shares the sRGB tint and linear relief across the moving parts and distant mesh", () => {
  const { color, finish } = dragonFinish(new Texture(), new Texture());
  const rig = automaticRig({ ...parts, color, finish });
  expect(color.colorSpace).toBe(SRGBColorSpace);
  expect(finish.colorSpace).toBe(NoColorSpace);
  for (const map of [color, finish]) {
    expect(map.flipY).toBe(false);
    expect(map.generateMipmaps).toBe(true);
  }
  const material = rig.pieces[0].material;
  for (const mesh of rig.pieces) expect(mesh.material).toBe(material);
  rig.update(new Vector3(0, 0, 8), false, Infinity, -1);
  expect(rig.pieces[0].geometry).toBe(parts.distant);
  expect(material.map).toBe(color);
  expect(material.bumpMap).toBe(finish);
  expect(material.roughnessMap).toBe(finish);
  expect(material.metalnessMap).toBe(finish);
  rig.dispose();
  color.dispose();
  finish.dispose();
});

it("preserves the Dragon's sling slot, guard, open sights and recessed muzzle", () => {
  const ray = new Raycaster();
  for (const geometry of [parts.body, parts.distant]) {
    const rifle = new Mesh(geometry);
    for (const [y, z] of [
      [-0.04, 0.274],
      [-0.042, -0.038],
    ]) {
      ray.set(new Vector3(0.1, y, z), new Vector3(-1, 0, 0));
      expect(ray.intersectObject(rifle)).toHaveLength(0);
    }
  }
  const body = new Mesh(parts.body);
  ray.set(new Vector3(0, 0.074, 0.45), new Vector3(0, 0, -1));
  expect(ray.intersectObject(body)).toHaveLength(0);
  ray.ray.origin.y = 0.072;
  expect(ray.intersectObject(body)[0].point.z).toBeCloseTo(-0.48, 2);
  ray.set(new Vector3(0, boreY, -0.6), new Vector3(0, 0, 1));
  expect(ray.intersectObject(body)[0].point.z).toBeGreaterThan(
    WEAPONS.dragon.muzzleZ + 0.01,
  );
  ray.ray.origin.x = 0.01;
  expect(ray.intersectObject(body)[0].point.z).toBeCloseTo(
    WEAPONS.dragon.muzzleZ,
    4,
  );
});

it("shows the magazine exchange only to nearby observers", () => {
  const { color, finish } = dragonFinish(new Texture(), new Texture());
  const rig = automaticRig({ ...parts, color, finish });
  const magazine = rig.group.getObjectByName("Magazine")!;
  const spent = rig.group.getObjectByName("Released magazine")!;
  const sample = (fraction: number, local = false) =>
    rig.update(
      new Vector3(),
      local,
      Infinity,
      fraction * WEAPONS.dragon.reloadSeconds,
    );
  sample(0.35);
  expect(magazine.visible).toBe(false);
  expect(spent.visible).toBe(true);
  expect(spent.position.z).toBeLessThan(-0.25);
  expect(spent.rotation.x).toBeGreaterThan(1);
  sample(0.35, true);
  expect(spent.visible).toBe(false);
  expect(magazine.visible).toBe(true);
  expect(magazine.position.length()).toBe(0);
  sample(0.45);
  expect(magazine.visible).toBe(true);
  expect(magazine.position.y).toBeLessThan(-0.2);
  sample(0.58);
  expect(magazine.position.length()).toBeCloseTo(0, 6);
  expect(magazine.rotation.x).toBeCloseTo(0, 6);
  sample(0.7);
  expect(spent.visible).toBe(false);
  rig.dispose();
  color.dispose();
  finish.dispose();
});
