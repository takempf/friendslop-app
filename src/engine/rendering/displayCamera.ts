import type { Camera, Euler } from "three";

// Rendering and projected HUD marks share a view. Pointer rays, sensors,
// network snapshots and the fixed-step simulation always see the original.
const views = new WeakMap<Camera, Camera>();

export function displayCamera(camera: Camera) {
  return views.get(camera) ?? camera;
}

export class ViewImpulse {
  private source?: Camera;
  private view?: Camera;

  clear() {
    if (this.source) views.delete(this.source);
    this.source = undefined;
  }

  present(camera: Camera, rotation: Euler) {
    const view = (this.view ??= camera.clone());
    if (this.source !== camera) {
      this.clear();
      this.source = camera;
      views.set(camera, view);
    }
    view.copy(camera, false);
    view.setRotationFromEuler(rotation);
    view.quaternion.premultiply(camera.quaternion);
    view.updateMatrixWorld();
  }
}
