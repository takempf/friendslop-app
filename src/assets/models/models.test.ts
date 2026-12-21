import { expect, it } from "vitest";
import { Vector3 } from "three";
import { loadModel } from "@/engine/rendering/loadModel";
import courier from "./characters/Courier.glb?url";
import dummy from "./characters/Dummy.glb?url";
import dragon from "./weapons/Dragon.glb?url";
import falcon from "./weapons/Falcon.glb?url";

const models = [
  { url: courier, parts: ["Shell", "Hardware"] },
  {
    url: dummy,
    parts: ["Head", "Torso", "Hip", "Arm", "Forearm", "Leg", "Shin"],
  },
  { url: falcon, parts: ["Body", "Slide", "Hammer", "Distant"] },
  { url: dragon, parts: ["Body", "Distant"] },
];

it.each(models)(
  "exports opaque, indexed meshes with usable normals and finish UVs for $url",
  async ({ url, parts }) => {
    const geometry = await loadModel(url, ...parts);
    for (const part of parts) {
      const mesh = geometry[part];
      expect(mesh.index!.count).toBeGreaterThan(0);
      const { normal, color, position, uv } = mesh.attributes;
      expect([normal.count, color.count, uv.count]).toEqual(
        Array(3).fill(position.count),
      );
      const n = new Vector3();
      let bad = 0;
      for (let i = 0; i < position.count; i++) {
        if (
          (color.itemSize === 4 && color.getW(i) !== 1) ||
          !Number.isFinite(uv.getX(i) + uv.getY(i)) ||
          !(Math.abs(n.fromBufferAttribute(normal, i).lengthSq() - 1) < 0.001)
        )
          bad++;
      }
      expect(bad, part).toBe(0);
    }
    if (geometry.Distant) {
      const { Distant, ...near } = geometry;
      const triangles = Object.values(near).reduce(
        (sum, g) => sum + g.index!.count / 3,
        0,
      );
      expect(triangles).toBeLessThan(20_000);
      expect(Distant.index!.count / 3).toBeLessThan(2500);
      Distant.computeBoundingBox();
      geometry.Body.computeBoundingBox();
      const box = Distant.boundingBox!;
      for (const key of ["min", "max"] as const)
        expect(
          box[key].distanceTo(geometry.Body.boundingBox![key]),
        ).toBeLessThan(0.015);
    }
  },
);
