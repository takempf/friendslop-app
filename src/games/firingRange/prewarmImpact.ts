import { Color, InstancedMesh, Mesh, type Object3D } from "three";

// Invisible and zero-count batches skip driver pipeline creation. Submit one
// clipped copy with the real scene lights, render target and vertex layout.
// Share the material and geometry, leaving the live batch free to take hits.
export function prewarmImpact(parent: Object3D, source: Mesh) {
  const { geometry, material } = source;
  let copy: Mesh;
  if (source instanceof InstancedMesh) {
    const batch = new InstancedMesh(geometry, material, 1);
    if (source.instanceColor) batch.setColorAt(0, new Color());
    copy = batch;
  } else copy = new Mesh(geometry, material);
  copy.position.y = -10000;
  copy.receiveShadow = source.receiveShadow;
  copy.frustumCulled = false;
  copy.onAfterRender = () => {
    copy.removeFromParent();
    if (copy instanceof InstancedMesh) copy.dispose();
  };
  parent.add(copy);
  return () => {
    copy.removeFromParent();
  };
}
