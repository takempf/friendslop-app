import {
  BufferGeometry,
  CircleGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Vector2,
} from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Assembly } from "@/engine/rendering/assembly";

// Keep the casing's three colours in their original UV bands.
const surfaces = {
  recess: { color: "#0c1016", band: 0 },
  bronze: { color: "#756650", band: 6 },
  gold: { color: "#e9af4c", band: 11 },
} as const;
type Surface = keyof typeof surfaces;

// The ejected brass is still a procedural surface of revolution.
export class WeaponMesh {
  private batch = new Assembly();

  private add(surface: Surface, geometry: BufferGeometry) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const { position: p, normal: n } = g.attributes;
    const uv = new Float32BufferAttribute(new Float32Array(p.count * 2), 2);
    const { color, band } = surfaces[surface];
    // Planar projection per face, padded on all four sides of each swatch.
    for (let i = 0; i < p.count; i += 3) {
      const end = Math.abs(n.getZ(i)) > 0.7,
        top = Math.abs(n.getY(i)) > 0.7;
      for (let j = i; j < i + 3; j++) {
        const u = end ? p.getX(j) * 4 : p.getZ(j);
        const v = top ? p.getX(j) * 3 : p.getY(j);
        uv.setXY(j, 0.61 + u / 960, (band + 0.67 + v / 350) / 15);
      }
    }
    g.setAttribute("uv", uv);
    this.batch.part(color, g);
  }

  turned(
    surface: Surface,
    y: number,
    profile: [z: number, radius: number][],
    x = 0,
    sides?: number,
  ) {
    // Terminate at the axis with a fan. Revolving a zero-radius ring would
    // leave collapsed triangles with undefined normals on the end face.
    const segments =
      sides ?? (Math.max(...profile.map(([, r]) => r)) < 5 ? 12 : 24);
    if (profile[0][1] === 0) {
      this.add(
        surface,
        new CircleGeometry(profile[1][1], segments)
          .rotateY(Math.PI)
          .translate(x, y, profile[0][0]),
      );
      profile = profile.slice(1);
    }
    if (profile.at(-1)![1] === 0) {
      this.add(
        surface,
        new CircleGeometry(profile.at(-2)![1], segments).translate(
          x,
          y,
          profile.at(-1)![0],
        ),
      );
      profile = profile.slice(0, -1);
    }
    if (profile.length < 2) return;
    const g = new LatheGeometry(
      profile.map(([z, r]) => new Vector2(r, z)),
      segments,
    );
    this.add(
      surface,
      toCreasedNormals(g, 0.75)
        .rotateX(Math.PI / 2)
        .translate(x, y, 0),
    );
  }
  finish() {
    return this.batch.finish().scale(0.001, 0.001, 0.001);
  }
}
