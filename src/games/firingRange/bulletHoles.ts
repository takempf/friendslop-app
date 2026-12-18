import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { randomStream } from "@/level/geometry";

// A recessed dark centre, fractured lip and a few bright chips. All marks
// in a batch share one cutout, rotated around the surface normal per hit.
export function holeBatch(capacity: number) {
  const random = randomStream(7325);
  const xyz = [0, 0, 0],
    rgb = new Color(0x0d0b09).toArray(),
    indices: number[] = [];
  const count = 24;
  const rim = new Color();
  for (let i = 0; i < count; i++) {
    const angle = (i * Math.PI * 2) / count;
    const x = Math.cos(angle),
      y = Math.sin(angle);
    const radius = 0.012 * (0.82 + 0.33 * random());
    const chip = radius + 0.004 + 0.012 * random() ** 3;
    xyz.push(x * radius, y * radius, 0, x * chip, y * chip, 0.0009);
    rgb.push(
      ...rim.setHex(0x201d1a).toArray(),
      ...rim
        .setHex(0xb3aaa0)
        .multiplyScalar(0.35 + 0.65 * random())
        .toArray(),
    );
    const a = 1 + i * 2,
      b = 1 + ((i + 1) % count) * 2;
    indices.push(0, a, b, a, a + 1, b + 1, a, b + 1, b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(rgb, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new InstancedMesh(
    geometry,
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.98,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
    capacity,
  );
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

const forward = new Vector3(0, 0, 1);
export function holePose(point: Vector3, normal: Vector3) {
  const angle = point.x * 71 + point.y * 131 + point.z * 43;
  const q = new Quaternion()
    .setFromUnitVectors(forward, normal)
    .multiply(new Quaternion().setFromAxisAngle(forward, angle));
  return new Matrix4()
    .makeRotationFromQuaternion(q)
    .setPosition(point.clone().addScaledVector(normal, 0.0006));
}
