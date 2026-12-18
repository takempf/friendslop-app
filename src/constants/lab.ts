export const LAB_SCOPE = "summit-physics:v1";

// The gallery opens west. Negative X leads deeper into the test hall.
export const LAB = {
  entrance: -2,
  back: -38,
  z: -20,
  halfWidth: 9.5,
  ceiling: 10,
  rackX: -5.5,
  rackZ: -16.8,
  reset: [-4.92, 1.32, -23.2] as [number, number, number],
  pivot: [-30, 6.6, -22] as [number, number, number],
};
export const POOL = {
  x: -19,
  z: LAB.z,
  halfX: 5,
  halfZ: 6,
  bottom: -1.25,
  water: -0.26,
};
export function inLab(p: { x: number; z: number }) {
  return (
    p.x < LAB.entrance &&
    p.x > LAB.back &&
    Math.abs(p.z - LAB.z) < LAB.halfWidth
  );
}
