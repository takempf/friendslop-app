import * as THREE from "three";

/** Physical buttons on side walls (X) or facing the aisle (Z). */
export function panelHitDistance(
  ray: THREE.Ray,
  anchor: THREE.Vector3,
  {
    width,
    height,
    axis = "x",
  }: { width: number; height: number; axis?: "x" | "z" },
) {
  if (ray.direction[axis] === 0) return -1;
  const distance = (anchor[axis] - ray.origin[axis]) / ray.direction[axis];
  if (distance < 0) return -1;
  const along = axis === "x" ? "z" : "x";
  const y = ray.origin.y + ray.direction.y * distance;
  const u = ray.origin[along] + ray.direction[along] * distance;
  return Math.abs(y - anchor.y) <= height / 2 &&
    Math.abs(u - anchor[along]) <= width / 2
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
