import {
  Matrix4,
  type DirectionalLight,
  type Object3D,
  type Scene,
} from "three";

// Summit's directional shadow camera follows the sun or moon around a fixed
// target. The player's view can move freely without changing that projection.
export function cacheDaylightShadows(scene: Scene, light: DirectionalLight) {
  const { shadow } = light;
  const previous = scene.onBeforeRender;
  const auto = shadow.autoUpdate;
  const casters: { id: number; matrix: Matrix4 }[] = [];
  let count = 0;
  function check(object: Object3D) {
    if (!object.castShadow || !("isMesh" in object)) return;
    const index = count++;
    const entry = (casters[index] ??= { id: -1, matrix: new Matrix4() });
    // Skinned and instanced geometry can move independently of the object.
    if (
      "isSkinnedMesh" in object ||
      "isInstancedMesh" in object ||
      entry.id !== object.id ||
      !entry.matrix.equals(object.matrixWorld)
    ) {
      shadow.needsUpdate = true;
      entry.id = object.id;
      entry.matrix.copy(object.matrixWorld);
    }
  }

  shadow.autoUpdate = false;
  // Three has updated every world matrix here, including interpolated Rapier
  // bodies, and hasn't submitted the shadow pass yet.
  scene.onBeforeRender = function (...args) {
    previous.apply(this, args);
    const camera = shadow.camera;
    const halfTexel = (camera.right - camera.left) / (2 * shadow.mapSize.x);
    if (
      !shadow.map ||
      light.position.distanceToSquared(camera.position) >= halfTexel ** 2
    )
      shadow.needsUpdate = true;
    count = 0;
    scene.traverseVisible(check);
    if (casters.length !== count) {
      shadow.needsUpdate = true;
      casters.length = count;
    }
  };
  return () => {
    scene.onBeforeRender = previous;
    shadow.autoUpdate = auto;
  };
}
