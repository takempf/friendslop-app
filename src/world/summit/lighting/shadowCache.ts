import {
  Matrix4,
  Mesh,
  type Camera,
  type DirectionalLight,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { RoomLights } from "./roomLights";
import { facilityView } from "../architecture/visibility";
import { applyWindowLight, daylightInView } from "./windowLight";
import { staticShadows } from "./staticShadows";

// Rapier interpolation can move fixed hoop transforms by a few ulps.
// Compare to the last accepted pose so slow motion still accumulates.
function changed(a: Matrix4, b: Matrix4) {
  for (let i = 0; i < 16; i++)
    if (Math.abs(a.elements[i] - b.elements[i]) > 1e-6) return true;
  return false;
}

// Summit's directional shadow camera follows the sun or moon around a fixed
// target. The player's view can move freely without changing that projection.
export function cacheDaylightShadows(
  scene: Scene,
  light: DirectionalLight,
  building?: {
    renderer: WebGLRenderer;
    casters: Scene;
    lighting?: RoomLights;
    camera?: Camera;
  },
) {
  const { shadow } = light;
  const updateWorld = scene.updateMatrixWorld;
  const inherited = !Object.hasOwn(scene, "updateMatrixWorld");
  const auto = shadow.autoUpdate;
  const layer =
    building && light.castShadow
      ? staticShadows(building.renderer, light, building.casters)
      : null;
  const casters: { id: number; geometry: number; matrix: Matrix4 }[] = [];
  let count = 0;
  let trackCasters = true;
  function check(object: Object3D) {
    if (!(object instanceof Mesh)) return;
    // Include late-mounted equipment and debris in the same lighting pass.
    applyWindowLight(object, building?.lighting?.tints);
    if (!trackCasters || !object.castShadow) return;
    const index = count++;
    const entry = (casters[index] ??= {
      id: -1,
      geometry: -1,
      matrix: new Matrix4(),
    });
    // Skinned and instanced geometry can move independently of the object.
    if (
      "isSkinnedMesh" in object ||
      "isInstancedMesh" in object ||
      entry.id !== object.id ||
      entry.geometry !== object.geometry.id ||
      changed(entry.matrix, object.matrixWorld)
    ) {
      shadow.needsUpdate = true;
      entry.id = object.id;
      entry.geometry = object.geometry.id;
      entry.matrix.copy(object.matrixWorld);
    }
  }

  // Check the completed scene graph before Three submits the shadow pass.
  // Leave onBeforeRender to r3f-perf. Its getter dispatches to the latest
  // assigned callback, so chaining a saved getter result would call itself.
  function updateAndCheckShadows(force?: boolean) {
    updateWorld.call(scene, force);
    // Leave both the caster snapshot and light projection at the last
    // actual draw. Re-entry compares against them before rendering.
    trackCasters =
      !building?.camera ||
      shadow.autoUpdate ||
      (light.castShadow &&
        (!shadow.map ||
          daylightInView(facilityView(building.camera).frustum, light)));
    count = 0;
    scene.traverseVisible(check);
    if (!trackCasters) return;
    const camera = shadow.camera;
    const halfTexel = (camera.right - camera.left) / (2 * shadow.mapSize.x);
    if (
      !shadow.map ||
      light.position.distanceToSquared(camera.position) >= halfTexel ** 2
    ) {
      layer?.invalidate();
      shadow.needsUpdate = true;
    }
    if (casters.length !== count) {
      shadow.needsUpdate = true;
      casters.length = count;
    }
  }
  if (layer) shadow.needsUpdate = true;
  shadow.autoUpdate = false;
  scene.updateMatrixWorld = updateAndCheckShadows;
  return () => {
    layer?.dispose();
    if (scene.updateMatrixWorld === updateAndCheckShadows) {
      if (inherited) Reflect.deleteProperty(scene, "updateMatrixWorld");
      else scene.updateMatrixWorld = updateWorld;
    }
    shadow.autoUpdate = auto;
  };
}
