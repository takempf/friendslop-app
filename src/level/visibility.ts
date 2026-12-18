import { Box3, Frustum, Matrix4, Vector3, type Camera } from "three";
import { inRange } from "@/constants/range";
import { gates } from "./fixtures";
import { rooms } from "./layout";

const {
  center: [x, , z],
  width,
  clearance,
} = gates.range;
const exit = new Box3(
  new Vector3(x - width / 2, 0, z - 0.3),
  new Vector3(x + width / 2, clearance, z + 0.3),
);
export const glazing = rooms.flatMap((room) =>
  room.pieces.flatMap((piece) =>
    "bays" in piece
      ? [
          new Box3().setFromCenterAndSize(
            new Vector3(...piece.center),
            new Vector3(...piece.size),
          ),
        ]
      : [],
  ),
);
const frustum = new Frustum();
const clip = new Matrix4();

// Far-depth testing hides the sky but cannot prevent the cloud prepass.
// The range is enclosed, so all views out must first cross its doorway.
export function exteriorVisible(camera: Camera) {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  if (inRange(camera.position) && !frustum.intersectsBox(exit)) return false;
  return glazing.some((window) => frustum.intersectsBox(window));
}
