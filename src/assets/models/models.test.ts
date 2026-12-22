import { expect, it } from "vitest";
import { Vector3, type BufferGeometry } from "three";
import * as models from "./sceneModels";

it.each(Object.entries(models))(
  "exports opaque, indexed meshes with usable normals and finish UVs for %s",
  (_name, geometry: Record<string, BufferGeometry>) => {
    for (const [part, mesh] of Object.entries(geometry)) {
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
      const seated = geometry.Body.boundingBox!.clone();
      // The curved magazine is a separate moving mesh on the Dragon.
      if (geometry.Magazine) {
        geometry.Magazine.computeBoundingBox();
        seated.union(geometry.Magazine.boundingBox!);
      }
      // The B-36 handle projects past the stock when closed. The clip
      // and cartridges are only visible with the action open.
      if (geometry === models.drahov) {
        geometry.Bolt.computeBoundingBox();
        seated.union(
          geometry.Bolt.boundingBox!.clone().translate(
            new Vector3(0, 0.016, 0),
          ),
        );
      }
      const box = Distant.boundingBox!;
      for (const key of ["min", "max"] as const)
        expect(box[key].distanceTo(seated[key])).toBeLessThan(0.015);
    }
  },
);
