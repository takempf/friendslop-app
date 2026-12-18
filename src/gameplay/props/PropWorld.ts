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
import { WoodDebris } from "./WoodDebris";
import { type Buoyancy, float } from "./buoyancy";
import {
  CRATE_COLLISION_GROUPS,
  GRAVITY,
  GROUND_RAY_COLLISION_GROUPS,
} from "@/constants/physics";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";

type Spec = Buoyancy & {
  shape?: "cylinder" | "sphere" | "capsule";
};
export const props = {
  crate: { size: [0.76, 0.76, 0.76], mass: 8, lift: 2.55 },
  drum: { size: [0.61, 0.91, 0.61], mass: 12, lift: 1.72, shape: "cylinder" },
  timber: { size: [0.24, 0.82, 0.24], mass: 2.5, lift: 2 },
  shelf: { size: [1.24, 0.15, 3.72], mass: 18, lift: 1.68 },
  brick: { size: [0.43, 0.425, 0.83], mass: 6, lift: 0.34 },
  pendulum: { size: [1.28, 1.28, 1.28], mass: 130, lift: 0.2, shape: "sphere" },
  head: { size: [0.31, 0.31, 0.31], mass: 3, lift: 1.4, shape: "sphere" },
  torso: { size: [0.31, 0.55, 0.45], mass: 11, lift: 1.24 },
  hip: { size: [0.29, 0.21, 0.4], mass: 6, lift: 1.1 },
  arm: { size: [0.135, 0.37, 0.135], mass: 1.5, lift: 0.88, shape: "capsule" },
  leg: { size: [0.185, 0.465, 0.185], mass: 3, lift: 0.94, shape: "capsule" },
} satisfies Record<string, Spec>;
export type Model = keyof typeof props;

type Anchor = "pendulum" | "dummy" | "left" | "right";
type PropData = {
  physicsProp: number;
  thrower?: number;
  panels?: PanelState[];
};
export function propData(body: Rapier.RigidBody | null) {
  const data = body?.userData as PropData | undefined;
  return Number.isInteger(data?.physicsProp) ? data : undefined;
}

type Part = {
  data: PropData;
  body: Rapier.RigidBody;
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
const velocity = new Vector3(),
  impulse = new Vector3(),
  point = new Vector3();

const sheetCenter = new Vector3();
const sheetRotation = new Quaternion();
const sheetBuoyancy: Buoyancy[] = crateFaces.map(({ area, outline }) => ({
  size: [2 * outline[2].x, 2 * outline[2].y, thickness],
  mass: (props.crate.mass * area) / shellArea,
  lift: 1.65,
}));

function floatProp(p: Part, dt: number) {
  const panels = p.data.panels;
  if (!panels || p.body.numColliders() === panels.length)
    return float(p, props[p.model], dt);
  // Open shells flood. Apply buoyancy only to the remaining wood, at
  // each panel's actual centre, so an asymmetric shell can tip over.
  let wet = false;
  for (const [index, panel] of panels.entries()) {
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

/** All movable props share Rapier, a ray query and stable network IDs. */
export class PropWorld {
  readonly parts: Part[] = [];
  readonly wood: WoodDebris;
  onSplinter?: (hit: Vector3) => void;
  readonly rapier: typeof Rapier;
  readonly world: Rapier.World;
  private readonly ray: Rapier.Ray;
  onSplash?: (position: Vector3, speed: number) => void;
  constructor(rapier: typeof Rapier, world: Rapier.World) {
    this.rapier = rapier;
    this.world = world;
    this.wood = new WoodDebris(rapier, world);
    this.ray = new rapier.Ray(new Vector3(), new Vector3());
  }

  readonly add = (
    model: Model,
    x: number,
    y: number,
    z: number,
    anchor?: Anchor,
  ) => {
    const spec: Spec = props[model];
    const [w, h, d] = spec.size;
    const r = this.rapier;
    const desc = anchor ? r.RigidBodyDesc.fixed() : r.RigidBodyDesc.dynamic();
    const data: PropData = { physicsProp: this.parts.length };
    const body = this.world.createRigidBody(
      desc
        .setTranslation(x, y, z)
        .setUserData(data)
        .setLinearDamping(0.09)
        .setAngularDamping(0.37)
        .setCcdEnabled(true),
    );
    const shape = r.ColliderDesc;
    const attach = (collider: Rapier.ColliderDesc, mass: number) =>
      this.world.createCollider(
        collider.setMass(mass).setFriction(0.67).setRestitution(0.095),
        body,
      );
    if (model === "crate") {
      // One rigid body keeps the surviving shell connected. Every sheet
      // has its own collider, so an opening works from either side.
      data.panels = crateFaces.map(({ normal, rotation, outline, area }) => {
        const { x, y, z } = normal
          .clone()
          .multiplyScalar(crateHalf - thickness / 2);
        const panel = shape
          .cuboid(outline[2].x, outline[2].y, thickness / 2)
          .setTranslation(x, y, z)
          .setRotation(rotation)
          .setCollisionGroups(CRATE_COLLISION_GROUPS);
        const collider = attach(panel, (spec.mass * area) / shellArea);
        return { handle: collider.handle, damage: 0, hits: [] };
      });
    } else {
      const collider =
        spec.shape === "cylinder"
          ? shape.cylinder(h / 2, w / 2)
          : spec.shape === "sphere"
            ? shape.ball(w / 2)
            : spec.shape === "capsule"
              ? shape.capsule((h - w) / 2, w / 2)
              : shape.cuboid(w / 2, h / 2, d / 2);
      attach(collider, spec.mass);
    }
    const position = new Vector3(x, y, z);
    this.parts.push({
      data,
      body,
      model,
      anchor,
      position,
      rotation: new Quaternion(),
      previous: position.clone(),
      before: new Quaternion(),
      wet: false,
      sleeping: false,
      broken: false,
    });
    return body;
  };

  release(anchor: Anchor) {
    for (const p of this.parts)
      if (p.anchor === anchor && p.body.isFixed()) {
        p.body.setBodyType(this.rapier.RigidBodyType.Dynamic, true);
        p.body.recomputeMassPropertiesFromColliders();
        p.body.wakeUp();
      }
  }
  damagePanel(
    id: number,
    face: number,
    shotId: string,
    localHit: Vector3,
    localDirection: Vector3,
    damage: number,
    strength: number,
    live = true,
  ) {
    const p = this.parts[id];
    const panel = p?.data.panels?.[face];
    if (
      !panel ||
      panel.damage >= sheetHealth ||
      panel.hits.some((h) => h.id === shotId)
    )
      return false;
    panel.hits.push({ id: shotId, point: localHit });
    panel.damage += damage;
    if (panel.damage < sheetHealth) {
      if (live)
        this.strike(
          id,
          localHit.clone().applyQuaternion(p.rotation).add(p.position),
          localDirection.clone().applyQuaternion(p.rotation),
          strength * 0.2,
        );
      return true;
    }

    const collider = this.world.getCollider(panel.handle);
    const hit = live
      ? this.wood.break(
          id,
          p.body,
          crateFaces[face],
          collider.mass(),
          localHit,
          localDirection,
          strength,
        )
      : undefined;
    this.world.removeCollider(collider, true);
    p.broken = p.body.numColliders() === 0;
    if (p.broken) p.body.setEnabled(false);
    else {
      p.body.recomputeMassPropertiesFromColliders();
      p.body.wakeUp();
    }
    if (hit) this.onSplinter?.(hit);
    return true;
  }
  strike(id: number, contact: Vector3, direction: Vector3, strength: number) {
    const p = this.parts[id];
    if (!p || p.broken || contact.distanceToSquared(p.position) > 6) return;
    const pinned = p.body.isFixed();
    if (p.anchor) this.release(p.anchor);
    // Apply at the hit point, including the moment around the centre of mass.
    impulse
      .copy(direction)
      .normalize()
      .multiplyScalar(
        pinned && p.model === "timber" ? Math.max(21, strength) : strength,
      );
    p.body.applyImpulseAtPoint(impulse, contact, true);
    if (pinned && p.model === "timber") {
      // Start the split at the joint, pushing the other half out of column.
      const other = this.parts.find(
        (item) => item !== p && item.anchor === p.anchor,
      );
      other?.body.applyImpulse(impulse.multiplyScalar(-0.34), true);
    }
  }
  blast(origin: Vector3) {
    for (const [id, p] of this.parts.entries()) {
      const ray = point.copy(p.position).sub(origin);
      const d = ray.length();
      if (d > 4) continue;
      ray.y += 0.6;
      this.strike(
        id,
        p.position,
        ray,
        Math.min(170, props[p.model].mass * 13) * (1 - d / 4),
      );
    }
  }
  pick(origin: Vector3, direction: Vector3) {
    this.ray.origin = origin;
    this.ray.dir = direction;
    const hit = this.world.castRay(
      this.ray,
      8,
      true,
      undefined,
      GROUND_RAY_COLLISION_GROUPS,
    );
    const parent = hit?.collider.parent();
    if (!hit || !parent) return;
    const id = propData(parent)?.physicsProp;
    if (id === undefined || !this.canCarry(id)) return;
    return { id, distance: hit.timeOfImpact };
  }
  canCarry(id: number) {
    const p = this.parts[id];
    return !!p && !p.broken && props[p.model].mass <= 15;
  }
  pull(id: number, target: Vector3) {
    const p = this.parts[id];
    if (!this.canCarry(id)) return;
    if (p.body.isFixed() && p.anchor) this.release(p.anchor);
    p.data.thrower = undefined;
    // A damped spring respects obstructions, weight and articulated joints.
    const mass = p.body.mass();
    const rate = 18 / Math.sqrt(1 + mass * 0.08);
    impulse
      .copy(target)
      .sub(p.position)
      .multiplyScalar(rate * rate)
      .addScaledVector(p.body.linvel(), -2 * rate);
    impulse.y -= GRAVITY;
    p.body.applyImpulse(
      impulse.clampLength(0, 110).multiplyScalar(mass * PHYSICS_STEP),
      true,
    );
    p.body.applyTorqueImpulse(
      velocity.copy(p.body.angvel()).multiplyScalar(-0.002 * mass),
      true,
    );
  }
  drop(id: number) {
    const p = this.parts[id];
    if (!p?.body.isDynamic()) return;
    p.data.thrower = undefined;
    // Cancel the pull spring's velocity, including an in-flight pickup.
    p.body.setLinvel(velocity.set(0, 0, 0), true);
  }
  launch(
    id: number,
    direction: Vector3,
    charge: number | null = null,
    thrower?: number,
  ) {
    const p = this.parts[id];
    if (!this.canCarry(id)) return;
    if (p.body.isFixed() && p.anchor) this.release(p.anchor);
    p.data.thrower = thrower;
    // A fixed energy budget sends heavy drums less far than crates. Cap
    // the boost for light jointed pieces. Gravity takes over immediately.
    const speed =
      (charge === null ? 9 : 6 + 10 * charge) *
      Math.sqrt(8 / Math.max(3, p.body.mass()));
    p.body.setLinvel(
      velocity.copy(direction).normalize().multiplyScalar(speed),
      true,
    );
  }
  step(dt: number) {
    // Debris shares the simulation clock but never dirties network snapshots.
    this.wood.step(dt);
    let changed = false;
    for (const p of this.parts) {
      if (p.broken || p.body.isFixed()) continue;
      if (p.body.isSleeping()) {
        // Stop replaying the final motion every time another object moves.
        if (!p.sleeping) {
          p.previous.copy(p.position.copy(p.body.translation()));
          const q = p.body.rotation();
          p.before.copy(p.rotation.set(q.x, q.y, q.z, q.w));
          p.data.thrower = undefined;
          p.sleeping = true;
        }
        continue;
      }
      p.sleeping = false;
      changed = true;
      p.previous.copy(p.position);
      p.before.copy(p.rotation);
      p.position.copy(p.body.translation());
      const q = p.body.rotation();
      p.rotation.set(q.x, q.y, q.z, q.w);
      const wet = floatProp(p, dt);
      if (wet && !p.wet && p.body.linvel().y < -0.85)
        this.onSplash?.(p.position, -p.body.linvel().y);
      p.wet = wet;
    }
    return changed;
  }

  protected removeFrom(start: number) {
    this.wood.clearFrom(start);
    for (const { body } of this.parts.splice(start)) {
      this.world.removeRigidBody(body);
    }
  }
}
