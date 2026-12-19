import {
  Matrix4,
  Mesh,
  type DirectionalLight,
  type Object3D,
  type Scene,
} from "three";
import { applyWindowLight } from "./windowLight";

// Summit's directional shadow camera follows the sun or moon around a fixed
// target. The player's view can move freely without changing that projection.
export function cacheDaylightShadows(scene: Scene, light: DirectionalLight) {
  const { shadow } = light;
  const updateWorld = scene.updateMatrixWorld;
  const inherited = !Object.hasOwn(scene, "updateMatrixWorld");
  const auto = shadow.autoUpdate;
  const casters: { id: number; matrix: Matrix4 }[] = [];
  let count = 0;
  function check(object: Object3D) {
    if (!(object instanceof Mesh)) return;
    // Include late-mounted equipment and debris in the same lighting pass.
    applyWindowLight(object);
    if (!object.castShadow) return;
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

  // Check the completed scene graph before Three submits the shadow pass.
  // Leave onBeforeRender to r3f-perf. Its getter dispatches to the latest
  // assigned callback, so chaining a saved getter result would call itself.
  function updateAndCheckShadows(force?: boolean) {
    updateWorld.call(scene, force);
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
  }
  shadow.autoUpdate = false;
  scene.updateMatrixWorld = updateAndCheckShadows;
  return () => {
    if (scene.updateMatrixWorld === updateAndCheckShadows) {
      if (inherited) Reflect.deleteProperty(scene, "updateMatrixWorld");
      else scene.updateMatrixWorld = updateWorld;
    }
    shadow.autoUpdate = auto;
  };
}
