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
import type { Blast } from "./blast";
import type { BreakCause } from "./woodFracture";
import { cutPins, isLumber, lumber, wallSheets, type Member } from "./walls";
import { type Buoyancy, float } from "./buoyancy";
import {
  CRATE_COLLISION_GROUPS,
  GRAVITY,
  GROUND_RAY_COLLISION_GROUPS,
} from "@/constants/physics";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import { inLab, type RagdollAnchor } from "@/constants/lab";
import type { ImpactSurface } from "@/level/impactSurface";

type Spec = Buoyancy & {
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

type Anchor = "pendulum" | RagdollAnchor;
type PropData = {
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

type Part = {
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

function sheetCollider(r: typeof Rapier, index: number) {
  const { normal, rotation, outline } = crateFaces[index];
  const { x, y, z } = normal.clone().multiplyScalar(crateHalf - thickness / 2);
  return r.ColliderDesc.cuboid(outline[2].x, outline[2].y, thickness / 2)
    .setTranslation(x, y, z)
    .setRotation(rotation)
    .setCollisionGroups(CRATE_COLLISION_GROUPS);
}

function shareEdge(a: number, b: number) {
  return Math.abs(crateFaces[a].normal.dot(crateFaces[b].normal)) < 0.5;
}

function floatProp(p: Part, dt: number) {
  const panels = p.data.panels;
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

/** All movable props share Rapier, a ray query and stable network IDs. */
export class PropWorld {
  readonly parts: Part[] = [];
  readonly wood: WoodDebris;
  readonly rigs = new Map<
    Anchor,
    {
      parts: Part[];
      mass: number;
      step: (dt: number) => void;
      impact: (part: Part, impulse: Vector3, contact: Vector3) => void;
    }
  >();
  readonly marks = new Map<
    string,
    {
      point: Vector3;
      normal: Vector3;
      surface: ImpactSurface;
      prop?: number;
      fracture: number;
    }
  >();
  readonly markLimit = 128;
  onSplinter?: (hit: Vector3) => void;
  onExplosion?: (blast: Blast) => void;
  onLaunch?: (position: Vector3, speed: number) => void;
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

  // Extra IDs are keyed to the original face, independent of hit order.
  sheetId(id: number, face: number) {
    return id + (face + 1) * this.parts.length;
  }
  sourceId(id: number) {
    return id % this.parts.length;
  }
  part(id: number): Part | undefined {
    return (
      this.parts[id] ??
      this.parts[this.sourceId(id)]?.sheets?.find(
        (p) => p.data.physicsProp === id,
      )
    );
  }
  *bodies() {
    for (const p of this.parts) {
      yield p;
      if (p.sheets) yield* p.sheets;
    }
  }

  mark(
    id: string,
    point: Vector3,
    normal: Vector3,
    target: number | ImpactSurface = "concrete",
    fracture = 1,
  ) {
    if (this.marks.has(id) || normal.lengthSq() < 0.5) return;
    if (this.marks.size >= this.markLimit)
      this.marks.delete(this.marks.keys().next().value!);
    this.marks.set(id, {
      point,
      normal: normal.normalize(),
      fracture,
      prop: typeof target === "number" ? target : undefined,
      surface:
        typeof target === "number" ? this.parts[target].data.surface : target,
    });
  }

  private makeBody(
    data: PropData,
    x: number,
    y: number,
    z: number,
    fixed = false,
  ) {
    const desc = this.rapier.RigidBodyDesc;
    return this.world.createRigidBody(
      (fixed ? desc.fixed() : desc.dynamic())
        .setTranslation(x, y, z)
        .setUserData(data)
        .setLinearDamping(0.09)
        .setAngularDamping(0.37)
        .setCcdEnabled(true),
    );
  }
  private attach(
    body: Rapier.RigidBody,
    collider: Rapier.ColliderDesc,
    mass: number,
  ) {
    return this.world.createCollider(
      collider.setMass(mass).setFriction(0.67).setRestitution(0.095),
      body,
    );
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
    const data: PropData = { physicsProp: this.parts.length, surface: "soft" };
    if (model === "crate" || isLumber(model)) data.surface = "plywood";
    else if (spec.shape === "cylinder" || model === "pendulum")
      data.surface = "steel";
    else if (model === "brick") data.surface = "concrete";
    if (spec.shape === "cylinder") data.material = "drum";
    const body = this.makeBody(
      data,
      x,
      y,
      z,
      !!anchor || model === "post" || model === "decking" || model === "timber",
    );
    const shape = this.rapier.ColliderDesc;
    let board: Member | undefined;
    if (model === "crate") {
      data.panels = sheetBuoyancy.map(({ mass }, i) => {
        const collider = this.attach(body, sheetCollider(this.rapier, i), mass);
        return { handle: collider.handle, damage: 0, hits: [] };
      });
    } else if (isLumber(model)) {
      board = { sheet: wallSheets[model], pins: new Set() };
      const collider = this.attach(
        body,
        shape
          .cuboid(w / 2, h / 2, d / 2)
          .setCollisionGroups(CRATE_COLLISION_GROUPS),
        spec.mass,
      );
      data.panels = [{ handle: collider.handle, damage: 0, hits: [] }];
      body.setAngularDamping(1.25);
    } else {
      const collider =
        spec.shape === "cylinder"
          ? shape.cylinder(h / 2, w / 2)
          : spec.shape === "sphere"
            ? shape.ball(w / 2)
            : spec.shape === "capsule"
              ? shape.capsule((h - w) / 2, w / 2)
              : shape.cuboid(w / 2, h / 2, d / 2);
      this.attach(body, collider, spec.mass);
    }
    const position = new Vector3(x, y, z);
    const rotation = new Quaternion();
    if (spec.shape === "cylinder") {
      // Stagger the welds and stencils without changing the round collider.
      rotation.setFromAxisAngle(
        new Vector3(0, 1, 0),
        Math.sin(data.physicsProp * 2.4) * (model === "drum" ? 0.85 : 0.18),
      );
      body.setRotation(rotation, true);
    }
    this.parts.push({
      data,
      body,
      board,
      model,
      anchor,
      position,
      rotation,
      previous: position.clone(),
      before: rotation.clone(),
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

  private freeSheet(p: Part, panel: PanelState, face: number): Part {
    // Keep the same crate-local frame for both sheets. Existing bullet
    // holes, the veneer and future impacts then need no coordinate change.
    const data = {
      ...p.data,
      physicsProp: this.sheetId(p.data.physicsProp, face),
    };
    const { x, y, z } = p.body.translation();
    const body = this.makeBody(data, x, y, z);
    body.setRotation(p.body.rotation(), true);
    this.world.removeCollider(this.world.getCollider(panel.handle), true);
    panel.handle = this.attach(
      body,
      sheetCollider(this.rapier, face),
      sheetBuoyancy[face].mass,
    ).handle;
    return {
      ...p,
      data,
      body,
      singleFace: face,
      position: p.position.clone(),
      previous: p.previous.clone(),
      rotation: p.rotation.clone(),
      before: p.before.clone(),
      sleeping: false,
    };
  }

  private articulate(p: Part, panels: PanelState[]) {
    if (p.body.numColliders() > 3) return;
    const faces = panels.flatMap((panel, i) =>
      panel.damage < sheetHealth ? [i] : [],
    );
    const edges: [number, number][] = [];
    for (const [i, a] of faces.entries()) {
      for (let j = i + 1; j < faces.length; j++) {
        if (shareEdge(a, faces[j])) edges.push([i, j]);
      }
    }
    // Three mutually perpendicular sheets form a stiff corner. A C or L
    // has no return to stop the unsupported edges rotating under load.
    if (edges.length === 3) return;
    p.singleFace = faces.at(-1);
    p.sheets = faces
      .slice(0, -1)
      .map((face) => this.freeSheet(p, panels[face], face));
    const parts = [...p.sheets, p];
    for (const [i, j] of edges) {
      const a = crateFaces[faces[i]].normal;
      const b = crateFaces[faces[j]].normal;
      const anchor = a
        .clone()
        .add(b)
        .multiplyScalar(crateHalf - thickness / 2);
      const axis = a.clone().cross(b).normalize();
      const joint = this.world.createImpulseJoint(
        this.rapier.JointData.revolute(anchor, anchor, axis),
        parts[i].body,
        parts[j].body,
        true,
      ) as Rapier.RevoluteImpulseJoint;
      joint.setContactsEnabled(false);
      // Model the fasteners as a damped torsion spring at the seam.
      // Resist actual torque so a loaded lid bends more than an empty one.
      joint.configureMotorModel(this.rapier.MotorModel.ForceBased);
      joint.configureMotorPosition(0, 165, 14);
      joint.setLimits(-0.27, 0.27);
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
    cause: BreakCause = "shot",
  ) {
    const source = this.sourceId(id);
    const root = this.parts[source];
    const panels = root?.data.panels;
    const panel = panels?.[face];
    if (
      !panel ||
      panel.damage >= sheetHealth ||
      panel.hits.some((h) => h.id === shotId)
    )
      return false;
    const p = root.sheets?.find((s) => s.singleFace === face) ?? root;
    panel.hits.push({ id: shotId, point: localHit, damage });
    panel.damage += damage;
    const breaks = panel.damage >= sheetHealth;
    const cut =
      p.board &&
      cutPins(this.world, p.board, localHit, breaks, live ? strength : 0);
    let fragmentStrength = strength;
    if (live && cause === "shot" && !cut) {
      // Strike before separation so the shell and fragments inherit the
      // same motion. Reserve part of a breaking shot for the torn pieces.
      // Limit the kick to 2.2 m/s as the shell gets down to one thin sheet.
      let transfer = breaks ? 0 : strength * 0.2;
      if (p.model === "crate")
        transfer = Math.min(
          strength * (breaks ? 0.55 : 1),
          p.body.mass() * 2.2,
        );
      if (transfer > 0) {
        this.strike(
          p.data.physicsProp,
          localHit.clone().applyQuaternion(p.rotation).add(p.position),
          localDirection.clone().applyQuaternion(p.rotation),
          transfer,
        );
        fragmentStrength -= transfer;
      }
    }
    if (!breaks) return true;

    const collider = this.world.getCollider(panel.handle);
    const hit = live
      ? this.wood.break(
          source,
          p.body,
          p.board?.sheet ?? crateFaces[face],
          collider.mass(),
          localHit,
          localDirection,
          fragmentStrength,
          cause,
        )
      : undefined;
    const com = p.body.worldCom();
    const linear = p.body.linvel();
    const spin = p.body.angvel();
    this.world.removeCollider(collider, true);
    if (p.body.numColliders() > 0) {
      this.articulate(p, panels);
      // Each new centre of mass inherits its velocity on the old rotating
      // shell. Changing the mass must not kick a falling sheet sideways.
      const inherit = (body: Rapier.RigidBody) => {
        body.recomputeMassPropertiesFromColliders();
        velocity.copy(body.worldCom()).sub(com);
        velocity.crossVectors(spin, velocity).add(linear);
        body.setLinvel(velocity, true);
        body.setAngvel(spin, true);
        body.wakeUp();
      };
      inherit(p.body);
      if (p.sheets) for (const sheet of p.sheets) inherit(sheet.body);
    } else if (root.sheets?.length) {
      // Rapier removes just the joints on the broken sheet. The remaining
      // edges retain their deflection, even if the original slot changes.
      const sheets = root.sheets;
      this.world.removeRigidBody(p.body);
      if (p === root) {
        Object.assign(root, sheets.pop()!);
        root.data.physicsProp = source;
      } else {
        sheets.splice(sheets.indexOf(p), 1);
      }
      root.sheets = sheets.length ? sheets : undefined;
      root.body.wakeUp();
      for (const sheet of sheets) sheet.body.wakeUp();
    } else {
      p.broken = true;
      p.body.setEnabled(false);
    }
    // A blast destroys many sheets at full health in one tick and already
    // has a positional sound. Don't stack a separate emitter per sheet.
    if (hit && cause === "shot") this.onSplinter?.(hit);
    return true;
  }
  strike(id: number, contact: Vector3, direction: Vector3, strength: number) {
    const p = this.part(id);
    if (!p || p.broken || contact.distanceToSquared(p.position) > 6) return;
    if (p.anchor) this.release(p.anchor);
    // Apply at the hit point, including the moment around the centre of mass.
    impulse.copy(direction).normalize().multiplyScalar(strength);
    p.body.applyImpulseAtPoint(impulse, contact, true);
    if (p.anchor) this.rigs.get(p.anchor)?.impact(p, impulse, contact);
  }
  blast(origin: Vector3) {
    for (const p of this.bodies()) {
      if (p.broken) continue;
      const center =
        p.singleFace === undefined
          ? p.position
          : sheetCenter.copy(p.body.worldCom());
      const ray = point.copy(center).sub(origin);
      const d = ray.length();
      if (d > 4) continue;
      ray.y += 0.6;
      // Pressure is strongest on the nearest skin. Bias the centre of
      // pressure towards it so offset loads impart torque as well as lift.
      let contact = center;
      if (p.data.panels) {
        let best = Infinity;
        for (let i = 0; i < p.body.numColliders(); i++) {
          const nearest = p.body.collider(i).projectPoint(origin, true);
          if (!nearest) continue;
          const distance = origin.distanceToSquared(nearest.point);
          if (distance >= best) continue;
          best = distance;
          contact = sheetCenter.lerpVectors(center, nearest.point, 0.4);
        }
      }
      this.strike(
        p.data.physicsProp,
        contact,
        ray,
        Math.min(
          170,
          (p.data.panels ? p.body.mass() : props[p.model].mass) * 13,
        ) *
          (1 - d / 4),
      );
    }
  }
  detonate(blast: Blast, live: boolean) {
    const p = this.parts[blast.id];
    if (p?.model !== "explosive" || p.broken) return false;
    p.broken = true;
    p.body.setEnabled(false);
    if (live) {
      this.blast(blast.origin);
      this.onExplosion?.(blast);
    }
    return true;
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
    const p = this.part(id);
    return !!p && !p.broken && !p.board?.pins.size && props[p.model].mass <= 15;
  }
  private connectedParts(p: Part) {
    const rig = p.anchor && this.rigs.get(p.anchor);
    if (rig) return rig.parts;
    const root = this.parts[this.sourceId(p.data.physicsProp)];
    const sheets = root.sheets;
    if (
      !sheets ||
      (sheets.length === 1 &&
        !shareEdge(root.singleFace!, sheets[0].singleFace!))
    )
      return [p];
    return [root, ...sheets];
  }
  pull(id: number, target: Vector3) {
    const p = this.part(id);
    if (!p || !this.canCarry(id)) return;
    if (p.body.isFixed() && p.anchor) this.release(p.anchor);
    p.data.thrower = undefined;
    // A damped spring respects obstructions, weight and articulated joints.
    const mass = p.body.mass();
    const rate = 18 / Math.sqrt(1 + mass * 0.08);
    impulse
      .copy(target)
      .sub(p.singleFace === undefined ? p.position : p.body.worldCom())
      .multiplyScalar(rate * rate)
      .addScaledVector(p.body.linvel(), -2 * rate);
    impulse.y -= GRAVITY;
    impulse.clampLength(0, 110).multiplyScalar(mass * PHYSICS_STEP);
    // Support the whole chain at the grip. The spring still pulls on just
    // the grabbed limb, so everything suspended from it can swing.
    const rig = p.anchor && this.rigs.get(p.anchor);
    if (rig) impulse.y -= GRAVITY * (rig.mass - mass) * PHYSICS_STEP;
    p.body.applyImpulse(impulse, true);
    p.body.applyTorqueImpulse(
      velocity.copy(p.body.angvel()).multiplyScalar(-0.002 * mass),
      true,
    );
  }
  drop(id: number) {
    const p = this.part(id);
    if (!p?.body.isDynamic()) return;
    // Cancel the pull spring's velocity, including an in-flight pickup.
    for (const part of this.connectedParts(p)) {
      part.data.thrower = undefined;
      part.body.setLinvel(velocity.set(0, 0, 0), true);
    }
  }
  launch(
    id: number,
    direction: Vector3,
    charge: number | null = null,
    thrower?: number,
  ) {
    const p = this.part(id);
    if (!p || !this.canCarry(id)) return;
    if (p.body.isFixed() && p.anchor) this.release(p.anchor);
    // Launch the whole connected mass so the first frame of a throw
    // doesn't yank the fasteners by accelerating just one sheet.
    const parts = this.connectedParts(p);
    const mass = parts.reduce((sum, part) => sum + part.body.mass(), 0);
    const speed =
      (charge === null ? 9 : 6 + 10 * charge) *
      Math.sqrt(8 / Math.max(3, mass));
    velocity.copy(direction).normalize().multiplyScalar(speed);
    this.onLaunch?.(p.position, speed);
    for (const part of parts) {
      part.data.thrower = thrower;
      part.body.setLinvel(velocity, true);
    }
  }
  step(dt: number) {
    // Debris shares the simulation clock but never dirties network snapshots.
    this.wood.step(dt);
    let changed = false;
    for (const p of this.bodies()) {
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
    // All parent and child rotations now represent the same solver tick.
    if (changed) for (const rig of this.rigs.values()) rig.step(dt);
    return changed;
  }

  protected removeFrom(start: number) {
    this.wood.clearFrom(start);
    for (const [id, mark] of this.marks) {
      if (
        !start ||
        (mark.prop === undefined
          ? inLab(mark.point)
          : this.sourceId(mark.prop) >= start)
      )
        this.marks.delete(id);
    }
    for (const { body, sheets, anchor } of this.parts.splice(start)) {
      if (anchor) this.rigs.delete(anchor);
      this.world.removeRigidBody(body);
      if (sheets)
        for (const sheet of sheets) this.world.removeRigidBody(sheet.body);
    }
  }
}
