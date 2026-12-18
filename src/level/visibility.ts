import { Box3, Frustum, Matrix4, Vector3, type Camera } from "three";
import { inLab } from "@/constants/lab";
import { inRange } from "@/constants/range";
import { gates } from "./fixtures";
import { rooms } from "./layout";

function opening(key: keyof typeof gates) {
  const {
    center: [x, , z],
    clearance,
    width,
  } = gates[key];
  return new Box3().setFromCenterAndSize(
    new Vector3(x, clearance / 2, z),
    key === "lab"
      ? new Vector3(0.6, clearance, width)
      : new Vector3(width, clearance, 0.6),
  );
}
const rangeExit = opening("range");
const labExit = opening("lab");
const courtEntry = opening("court");
const windows = rooms.flatMap((room) =>
  room.pieces.flatMap((piece) =>
    "bays" in piece
      ? [
          {
            zone: room.zone,
            box: new Box3().setFromCenterAndSize(
              new Vector3(...piece.center),
              new Vector3(...piece.size),
            ),
          },
        ]
      : [],
  ),
);
export const glazing = windows.map(({ box }) => box);
const frustum = new Frustum();
const clip = new Matrix4();

// Far-depth testing hides the sky but cannot prevent the cloud prepass.
// In enclosed rooms any view of the sky must first cross the doorway.
export function exteriorVisible(camera: Camera) {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  if (inRange(camera.position) && !frustum.intersectsBox(rangeExit))
    return false;
  if (inLab(camera.position) && !frustum.intersectsBox(labExit)) return false;
  // The long glazed sidelines extend beyond both sides of the gallery.
  // From this side of the partition they're only visible through the gate.
  const canSeeCourt =
    camera.position.z >= courtEntry.min.z || frustum.intersectsBox(courtEntry);
  return windows.some(
    ({ zone, box }) =>
      (zone !== "court" || canSeeCourt) && frustum.intersectsBox(box),
  );
}
