import * as THREE from "three";

/** The court button and action signs run along the Z axis. Their visible
 * face can sit a little behind or ahead of the interaction anchor. */
export function panelHitDistance(
  ray: THREE.Ray,
  anchor: THREE.Vector3,
  {
    width,
    height,
    x = anchor.x,
  }: { width: number; height: number; x?: number },
) {
  if (ray.direction.x === 0) return -1;
  const distance = (x - ray.origin.x) / ray.direction.x;
  if (distance < 0) return -1;
  const y = ray.origin.y + ray.direction.y * distance;
  const z = ray.origin.z + ray.direction.z * distance;
  return Math.abs(y - anchor.y) <= height / 2 &&
    Math.abs(z - anchor.z) <= width / 2
    ? distance
    : -1;
}

/**
 * Turns a reticle position into a world-space direction from the camera.
 *
 * `screenX`/`screenY` are in units of viewport height (the units `aimState`
 * uses), with the origin at screen centre; NDC is height-normalised on Y and
 * width-normalised on X, so only X needs the aspect divide.
 */
export function screenToWorldDirection(
  camera: THREE.Camera,
  screenX: number,
  screenY: number,
  aspect: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  return out
    .set((screenX * 2) / aspect, screenY * 2, 0.5)
    .unproject(camera)
    .sub(camera.position)
    .normalize();
}
