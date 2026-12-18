import { RepeatWrapping, RGFormat } from "three";
import { expect, it } from "vitest";
import { cloudNoise } from "./cloudField";

it("fits both cloud fields in 512 KiB and wraps the cell distances on every axis", () => {
  const volume = cloudNoise();
  const { data, width, height, depth } = volume.image;
  expect(volume.format).toBe(RGFormat);
  expect([width, height, depth]).toEqual([64, 64, 64]);
  expect([volume.wrapS, volume.wrapT, volume.wrapR]).toEqual(
    Array(3).fill(RepeatWrapping),
  );
  if (!(data instanceof Uint8Array))
    throw Error("Expected packed cloud fields");
  expect(data.byteLength).toBe(512 * 1024);
  // One voxel is 1/8 of a cell. Even across tile seams the distance
  // to the nearest seed can change by at most one voxel (32 levels).
  const cell = (x: number, y: number, z: number) =>
    data[2 * (x + width * (y + height * z)) + 1];
  let jump = 0;
  for (let a = 0; a < width; a++)
    for (let b = 0; b < width; b++) {
      jump = Math.max(
        jump,
        Math.abs(cell(0, a, b) - cell(width - 1, a, b)),
        Math.abs(cell(a, 0, b) - cell(a, height - 1, b)),
        Math.abs(cell(a, b, 0) - cell(a, b, depth - 1)),
      );
    }
  expect(jump).toBeGreaterThan(0);
  expect(jump).toBeLessThanOrEqual(32);
  volume.dispose();
});
