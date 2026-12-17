import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshLambertMaterial,
  Vector3,
} from "three";
import { rooms } from "./layout";
import { randomStream } from "./geometry";

// All three slabs sit on one summit. Distance to the closest edge controls
// the cliff, including the recess between the range and the court.
const footprint = rooms.map((room) => room.floor);
function distanceToSlab(x: number, z: number) {
  let closest = Infinity;
  for (const { center, size } of footprint) {
    closest = Math.min(
      closest,
      Math.hypot(
        Math.max(0, Math.abs(x - center[0]) - size[0] / 2),
        Math.max(0, Math.abs(z - center[2]) - size[2] / 2),
      ),
    );
  }
  return closest;
}

function terrainHeight(x: number, z: number, noise: number) {
  const distance = distanceToSlab(x, z);
  const r = Math.hypot(x, z + 10);
  const bearing = Math.atan2(z + 10, x);
  const summit = -0.48 - 1.5 * Math.max(0, distance - 1);
  const foothills =
    -32 + 4 * Math.sin(z * 0.14) + 4 * Math.cos(x * 0.15 + z * 0.07);
  const ridge = r + 8 * Math.sin(bearing * 5) + 7 * Math.cos(bearing * 8);
  const near =
    Math.max(0, 1 - Math.abs(ridge - 78) / 23) *
    (23 + 7 * Math.cos(bearing * 11));
  const peaks =
    Math.max(0, 1 - Math.abs(ridge - 121) / 39) *
    (40 + 10 * Math.sin(bearing * 9) + 6 * Math.cos(bearing * 19));
  const valley = foothills + Math.max(near, peaks);
  const crags = noise * Math.min(distance * 0.32, r > 95 ? 11 : 4);
  // The far end of the hall reaches the ridge. Keep even the coarse
  // mountain triangles adjoining the foundation below the slab.
  return (
    summit +
    MathUtils.smoothstep(distance, 8, 18) * Math.max(0, valley - summit) +
    crags
  );
}

// Concentrate triangles near the playable space, then use broad facets for the skyline.
function axis() {
  const values = [0];
  for (let i = 2; i < 220; i += i < 40 ? 2 : i < 86 ? 4 : 7) values.push(i);
  return [
    ...values
      .slice(1)
      .reverse()
      .map((i) => -i),
    ...values,
  ];
}

class Facets {
  positions: number[] = [];
  colors: number[] = [];
  add(a: Vector3, b: Vector3, c: Vector3, color: Color) {
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 3; i++) this.colors.push(color.r, color.g, color.b);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    g.computeVertexNormals();
    return g;
  }
}

function evergreen() {
  const facets = new Facets();
  for (const [y, h, r, hex] of [
    [0, 0.73, 0.26, 0x193e3d],
    [0.3, 0.65, 0.21, 0x245349],
    [0.57, 0.58, 0.15, 0x396a58],
  ]) {
    const apex = new Vector3(0, y + h, 0);
    const ring = (i: number) =>
      new Vector3(
        r * Math.cos((i * 2 * Math.PI) / 5),
        y,
        r * Math.sin((i * 2 * Math.PI) / 5),
      );
    for (let i = 0; i < 5; i++)
      facets.add(ring(i), apex, ring(i + 1), new Color(hex));
  }
  return facets.geometry();
}

export const WATER_Y = -28;
export function createLandscape() {
  const random = randomStream(742);
  const facets = new Facets();
  const coords = axis();
  const grid = coords.map((z) =>
    coords.map((x) => {
      const jitter = Math.max(Math.abs(x), Math.abs(z)) > 90 ? 3.8 : 0.94;
      const u = x + (random() - 0.5) * jitter,
        v = z - 10 + (random() - 0.5) * jitter;
      return new Vector3(u, terrainHeight(u, v, random() - 0.5), v);
    }),
  );
  const groves: Vector3[] = [];
  const normal = new Vector3(),
    edge = new Vector3(),
    color = new Color();
  function face(a: Vector3, b: Vector3, c: Vector3) {
    const x = (a.x + b.x + c.x) / 3,
      y = (a.y + b.y + c.y) / 3,
      z = (a.z + b.z + c.z) / 3;
    normal.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
    const slope = normal.y;
    const far = MathUtils.smoothstep(Math.hypot(x, z + 10), 68, 102);
    const stone = slope < 0.62;
    color.setHex(stone ? 0x656966 : 0x708554);
    color.lerp(stone ? granite : pine, far);
    color.lerp(
      snow,
      MathUtils.smoothstep(y, 5, 15) * MathUtils.smoothstep(slope, 0.24, 0.58),
    );
    color.multiplyScalar(0.8 + random() * 0.34);
    facets.add(a, b, c, color);
    if (y < WATER_Y + 1 || y > -4 || slope < 0.4 || far > 0.94) return;
    const cluster = Math.sin(x * 0.29) + Math.sin(z * 0.23 + x * 0.07);
    if (random() < 0.23 + 0.2 * cluster)
      groves.push(new Vector3(x, y - 0.44, z));
  }
  const granite = new Color("#556173"),
    pine = new Color("#365457"),
    snow = new Color("#f1f5f7");
  for (let j = 1; j < grid.length; j++)
    for (let i = 1; i < grid.length; i++) {
      const a = grid[j - 1][i - 1],
        b = grid[j][i - 1],
        c = grid[j][i],
        d = grid[j - 1][i];
      if (random() < 0.5) {
        face(a, b, c);
        face(a, c, d);
      } else {
        face(a, b, d);
        face(b, c, d);
      }
    }
  const forest = new InstancedMesh(
    evergreen(),
    new MeshLambertMaterial({ vertexColors: true }),
    groves.length,
  );
  const transform = new Matrix4();
  groves.forEach((p, i) => {
    const h = 2.7 + random() * 4.2;
    transform.makeScale(h * 0.77, h, h * 0.77).setPosition(p);
    forest.setMatrixAt(i, transform);
    forest.setColorAt(i, color.setScalar(0.65 + random() * 0.6));
  });
  forest.computeBoundingSphere();
  const terrain = facets.geometry();
  return {
    terrain,
    forest,
    dispose() {
      terrain.dispose();
      forest.dispose();
      forest.geometry.dispose();
      forest.material.dispose();
    },
  };
}
