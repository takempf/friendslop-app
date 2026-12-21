import { Mesh, Raycaster, Vector3, type BufferGeometry } from "three";
import { expect, it } from "vitest";
import { barrel, falconProfile, profile, slide } from "./falconSlide";
import { gunModel } from "./gunModels";
import { WeaponMesh } from "./weaponMesh";

// The draw batch duplicates vertices for hard edges and different finishes.
// Every geometric edge should still have two oppositely wound neighbours.
function checkSkin(g: BufferGeometry) {
  const { position, normal } = g.attributes;
  const edges = new Map<string, number>();
  const key = (v: Vector3) =>
    v
      .toArray()
      .map((n) => Math.round(n * 1e7))
      .join(",");
  let minArea = Infinity,
    minNormal = Infinity;
  for (let i = 0; i < position.count; i += 3) {
    const p = [0, 1, 2].map((j) =>
      new Vector3().fromBufferAttribute(position, i + j),
    );
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    minArea = Math.min(minArea, n.length());
    n.normalize();
    for (let j = 0; j < 3; j++) {
      const v = new Vector3().fromBufferAttribute(normal, i + j);
      minNormal = Math.min(minNormal, n.dot(v));
      const edge = key(p[j]) + " -> " + key(p[(j + 1) % 3]);
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  expect(minArea).toBeGreaterThan(1e-12);
  const unmatched = [...edges].filter(
    ([e, count]) =>
      count !== 1 || !edges.has(e.split(" -> ").reverse().join(" -> ")),
  );
  expect(unmatched.slice(0, 6)).toEqual([]);
  expect(minNormal).toBeGreaterThan(0);
}

it("keeps the pistol body and hammer closed with outward-facing normals", () => {
  const model = gunModel("falcon9");
  checkSkin(model.body);
  checkSkin(model.hammer!);
});

it.each([
  profile,
  falconProfile({
    halfWidth: 15.5,
    height: 32,
    rise: 10,
    bore: 17,
    barrelRadius: 9.8,
    guideRadius: 10.2,
    guideRecess: 4.2,
    portLength: 28,
    portCenter: -22,
    sill: 13,
    muzzle: -155,
  }),
])(
  "joins the slide walls, port and muzzle with a $portLength mm opening",
  (d) => {
    const shell = new Mesh(slide(d));
    checkSkin(shell.geometry);
    const kit = new WeaponMesh();
    barrel(kit, d);
    const fixed = new Mesh(kit.finish());
    checkSkin(fixed.geometry);
    const ray = new Raycaster();
    const sideHit = (mesh: Mesh, y: number, z: number) => {
      ray.set(new Vector3(0.05, y / 1000, z / 1000), new Vector3(-1, 0, 0));
      return ray.intersectObject(mesh)[0];
    };
    const flank = (mesh: Mesh, y: number, z: number) =>
      sideHit(mesh, y, z).point.x * 1000;
    const middle = (d.sill + d.shoulder) / 2;
    expect(flank(fixed, middle, d.portCenter)).toBeCloseTo(
      d.halfWidth - d.wall - d.clearance,
      4,
    );
    // The window must not leave a vertical highlight on the uncut
    // metal below the sill or across the opposite side of the crown.
    const crown = (z: number) => {
      ray.set(
        new Vector3(-d.halfWidth / 2000, 0.05, z / 1000),
        new Vector3(0, -1, 0),
      );
      return ray.intersectObject(shell)[0].normal!;
    };
    const reference = crown(d.front - 1);
    for (const z of [
      d.front - 1,
      d.front + 1,
      d.portCenter,
      d.rear - 1,
      d.rear + 1,
    ]) {
      const wall = sideHit(shell, d.sill - 1, z);
      expect(wall.point.x * 1000).toBeCloseTo(d.halfWidth, 4);
      expect(wall.normal!.x).toBeCloseTo(1, 5);
      expect(crown(z).distanceTo(reference)).toBeLessThan(1e-5);
      expect(flank(shell, middle, z)).toBeCloseTo(
        z > d.front && z < d.rear ? -d.halfWidth + d.wall : d.halfWidth,
        4,
      );
    }
    for (const travel of [0, d.stroke / 2, d.stroke]) {
      shell.position.z = travel / 1000;
      shell.updateMatrixWorld();
      ray.set(new Vector3(0, d.bore / 1000, -0.25), new Vector3(0, 0, 1));
      expect(ray.intersectObject(shell)[0].point.z).toBeGreaterThan(0);
      expect(ray.intersectObject(fixed)[0].point.z).toBeCloseTo(
        (d.front - 0.5) / 1000,
        5,
      );
      ray.set(
        new Vector3((d.barrelRadius + 1) / 1000, d.bore / 1000, -0.25),
        new Vector3(0, 0, 1),
      );
      expect(ray.intersectObject(shell)[0].point.z).toBeCloseTo(
        (d.nose + travel) / 1000,
        5,
      );
    }
  },
);
