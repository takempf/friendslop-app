import { Quaternion, Vector2, Vector3 } from "three";

export const thickness = 0.018;
export const crateHalf = 0.38;
const inner = crateHalf - thickness;
const up = new Vector3(0, 1, 0);
const right = new Vector3(1, 0, 0);

// Each sheet has its own coordinate system. Grain runs along local Y,
// +Z faces out. The lids cover the sides and the front covers the returns.
export const crateFaces = Array.from({ length: 6 }, (_, i) => {
  const rotation = new Quaternion().setFromAxisAngle(
    i < 4 ? up : right,
    (i < 4 ? i : i === 4 ? -1 : 1) * (Math.PI / 2),
  );
  const w = i === 1 || i === 3 ? inner : crateHalf;
  const h = i < 4 ? inner : crateHalf;
  const fasteners = [];
  const joint = crateHalf - thickness / 2;
  for (const sign of [-1, 1]) {
    for (const offset of [-0.31, 0, 0.31]) {
      if (w === crateHalf) fasteners.push(new Vector2(sign * joint, offset));
      if (h === crateHalf) fasteners.push(new Vector2(offset, sign * joint));
    }
  }
  return {
    area: 4 * w * h,
    depth: thickness,
    offset: joint,
    solid: false,
    fasteners,
    rotation,
    normal: new Vector3(0, 0, 1).applyQuaternion(rotation),
    shift: new Vector2(i * 0.37, i * 0.53),
    outline: [
      new Vector2(-w, -h),
      new Vector2(w, -h),
      new Vector2(w, h),
      new Vector2(-w, h),
    ],
  };
});

export const shellArea = crateFaces.reduce((sum, face) => sum + face.area, 0);

export type Sheet = (typeof crateFaces)[number];

export const sheetHealth = 4;
export type PanelState = {
  handle: number;
  damage: number;
  hits: { id: string; point: Vector3; damage: number }[];
};
