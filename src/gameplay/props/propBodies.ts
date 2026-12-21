import type Rapier from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import {
  type PanelState,
  crateFaces,
  crateHalf,
  thickness,
  shellArea,
  sheetHealth,
} from "./crate";
import { lumber, type Member } from "./walls";
import { type Buoyancy, float, nearPool } from "./buoyancy";
import { CRATE_COLLISION_GROUPS } from "@/constants/physics";
import { type RagdollAnchor } from "@/constants/lab";
import type { ImpactSurface } from "@/gameplay/impacts/impactSurface";

export type Spec = Buoyancy & {
  shape?: "cylinder" | "sphere" | "capsule";
};
const drum = {
  size: [0.61, 0.91, 0.61],
  mass: 12,
  lift: 1.72,
  shape: "cylinder",
} satisfies Spec;
export const props = {
  ...lumber,
  crate: { size: [0.76, 0.76, 0.76], mass: 8, lift: 2.55 },
  drum,
  explosive: { ...drum, mass: 14, lift: 1.45 },
  brick: { size: [0.43, 0.425, 0.83], mass: 6, lift: 0.34 },
  pendulum: { size: [1.28, 1.28, 1.28], mass: 130, lift: 0.2, shape: "sphere" },
  head: { size: [0.31, 0.31, 0.31], mass: 3, lift: 1.4, shape: "sphere" },
  torso: { size: [0.31, 0.55, 0.45], mass: 11, lift: 1.24 },
  hip: { size: [0.29, 0.21, 0.4], mass: 6, lift: 1.1 },
  arm: { size: [0.135, 0.37, 0.135], mass: 1.5, lift: 0.88, shape: "capsule" },
  forearm: {
    size: [0.128, 0.4, 0.128],
    mass: 1.5,
    lift: 0.88,
    shape: "capsule",
  },
  leg: { size: [0.185, 0.465, 0.185], mass: 3, lift: 0.94, shape: "capsule" },
  shin: { size: [0.16, 0.465, 0.16], mass: 3, lift: 0.94, shape: "capsule" },
} satisfies Record<string, Spec>;
export type Model = keyof typeof props;

export type Anchor = "pendulum" | RagdollAnchor;
export type PropData = {
  physicsProp: number;
  surface: ImpactSurface;
  material?: "drum";
  thrower?: number;
  panels?: PanelState[];
};
export function propData(body: Rapier.RigidBody | null) {
  const data = body?.userData as PropData | undefined;
  return Number.isInteger(data?.physicsProp) ? data : undefined;
}

export type Part = {
  data: PropData;
  body: Rapier.RigidBody;
  board?: Member;
  hinge?: {
    dislocated: boolean;
    strike: (contact: Vector3, impulse: Vector3) => void;
  };
  // An unbraced shell has one body per sheet. The highest surviving
  // face keeps the original prop ID and owns the other sheets.
  singleFace?: number;
  sheets?: Part[];
  model: Model;
  anchor?: Anchor;
  position: Vector3;
  rotation: Quaternion;
  previous: Vector3;
  before: Quaternion;
  wet: boolean;
  sleeping: boolean;
  broken: boolean;
};
const sheetCenter = new Vector3();
const sheetRotation = new Quaternion();
export const sheetBuoyancy: Buoyancy[] = crateFaces.map(
  ({ area, outline }) => ({
    size: [2 * outline[2].x, 2 * outline[2].y, thickness],
    mass: (props.crate.mass * area) / shellArea,
    lift: 1.65,
  }),
);

export function sheetCollider(r: typeof Rapier, index: number) {
  const { normal, rotation, outline } = crateFaces[index];
  const { x, y, z } = normal.clone().multiplyScalar(crateHalf - thickness / 2);
  return r.ColliderDesc.cuboid(outline[2].x, outline[2].y, thickness / 2)
    .setTranslation(x, y, z)
    .setRotation(rotation)
    .setCollisionGroups(CRATE_COLLISION_GROUPS);
}

export function shareEdge(a: number, b: number) {
  return Math.abs(crateFaces[a].normal.dot(crateFaces[b].normal)) < 0.5;
}

export function floatProp(p: Part, dt: number) {
  const panels = p.data.panels;
  // Reject dry crates before crossing into Rapier or transforming up to
  // six sheet centres. A detached panel retains the old crate origin.
  if (panels && !nearPool(p.position, crateHalf)) return false;
  if (!panels || p.body.numColliders() === panels.length)
    return float(p, props[p.model], dt);
  // Open shells flood. Apply buoyancy only to the remaining wood, at
  // each panel's actual centre, so an asymmetric shell can tip over.
  let wet = false;
  for (const [index, panel] of panels.entries()) {
    if (p.singleFace !== undefined && p.singleFace !== index) continue;
    if (panel.damage >= sheetHealth) continue;
    const face = crateFaces[index];
    sheetCenter
      .copy(face.normal)
      .multiplyScalar(crateHalf - thickness / 2)
      .applyQuaternion(p.rotation)
      .add(p.position);
    sheetRotation.multiplyQuaternions(p.rotation, face.rotation);
    if (
      float(
        { body: p.body, position: sheetCenter, rotation: sheetRotation },
        sheetBuoyancy[index],
        dt,
      )
    )
      wet = true;
  }
  return wet;
}
