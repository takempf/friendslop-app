import { networkTime, ownerAge } from "@/engine/networking/motion";
import { Quaternion, Vector3 } from "three";
import { LAB_SCOPE, POOL } from "@/constants/lab";
import type {
  ISharedWorld,
  SessionRecord,
} from "@/engine/networking/ISharedWorld";
import type { HeldProp } from "@/gameplay/equipment/EquipmentBehavior";
import { IMPACT_SCOPE, SHOT_SCOPE } from "@/gameplay/impacts/events";
import {
  isWeapon,
  shotImpulse,
  stoneImpact,
} from "@/gameplay/equipment/weapons";
import type { SummitProps } from "@/world/summit/props";
import { isImpactSurface } from "@/gameplay/impacts/impactSurface";
import { crateFaces, sheetHealth } from "./crate";
import { blastContacts, ignitionChain } from "./blast";

const field = "summit-pull:v2";
const fractures = "summit-wood:v2";
const panelDamage = {
  falcon9: 1,
  kestrel: 2,
  cmp150: 1,
  dragon: 2,
  b36: sheetHealth,
  blast: sheetHealth,
};
const checkpoints = "summit-props:v1";
function point(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((v) => Number.isFinite(v) && Math.abs(v) < 200)
  );
}

function recordHit(
  props: SummitProps,
  shared: ISharedWorld,
  owner: number,
  id: string,
  weapon: keyof typeof panelDamage,
  {
    prop,
    face,
    hit,
    direction,
  }: { prop: number; face: number; hit: Vector3; direction: Vector3 },
) {
  const panel = props.parts[prop].data.panels?.[face];
  if (
    !panel ||
    panel.damage >= sheetHealth ||
    panel.hits.some((h) => h.id === id)
  )
    return;
  // Reserve up to four slots per sheet per 32-bit Yjs client. Two
  // simultaneous shooters cannot overwrite one another's damage.
  const slot =
    (prop * crateFaces.length + face) * sheetHealth + panel.hits.length;
  shared.setRecord(fractures, slot * 2 ** 32 + owner, {
    id,
    owner,
    labEpoch: shared.epoch(LAB_SCOPE),
    prop,
    face,
    weapon,
    time: networkTime() / 1000,
    hit: hit.toArray(),
    direction: direction.normalize().toArray(),
  });
}

// Only the shooter decides which drums and faces were in range. Persist
// the spent drums with the lab and the fractures with the original wood.
function ignite(
  props: SummitProps,
  shared: ISharedWorld,
  owner: number,
  impact: Vector3,
  direct?: number,
) {
  for (const [id, vent] of ignitionChain(props, impact, direct)) {
    const origin = props.parts[id].position;
    const contacts = blastContacts(props, origin);
    shared.setRecord(LAB_SCOPE, id, {
      origin: origin.toArray(),
      vent: vent.toArray(),
      owner,
      time: networkTime() / 1000,
    });
    for (const hit of contacts)
      recordHit(props, shared, owner, "blast:" + id, "blast", hit);
  }
}

// Shots use the collider selected by the actual ballistic sweep. The ray
// used to zero a gun's sights never applies an impulse.
function impact(
  props: SummitProps,
  {
    id,
    from,
    to,
    weapon,
    explosion,
    prop,
    face,
    kind,
    incoming,
  }: SessionRecord,
  shared: ISharedWorld,
  me: number,
  local: boolean,
) {
  if (!point(to) || !point(from)) return;
  const end = new Vector3(...to);
  if (explosion) {
    props.blast(end);
    if (local) ignite(props, shared, me, end);
    return;
  }
  if (!isWeapon(weapon)) return;
  const direction = point(incoming)
    ? new Vector3(...incoming)
    : end.clone().sub(new Vector3(...from));
  if (typeof prop === "number" && Number.isInteger(prop)) {
    const p = props.part(prop);
    if (p?.model === "explosive" && kind !== "melee") {
      if (!p.broken && local && end.distanceToSquared(p.position) < 1)
        ignite(props, shared, me, end, prop);
    } else if (p?.data.panels && kind !== "melee") {
      // Record only confirmed ballistic contacts. The collider identifies
      // the sheet even when the shot entered through an existing hole.
      if (local && typeof face === "number" && typeof id === "string") {
        // Fractures stay keyed to the original crate and face, even after
        // that sheet acquires an independent pose and interaction ID.
        const inverse = p.rotation.clone().invert();
        recordHit(props, shared, me, id, weapon, {
          prop: props.sourceId(prop),
          face,
          hit: end.clone().sub(p.position).applyQuaternion(inverse),
          direction: direction.clone().applyQuaternion(inverse),
        });
      }
    } else props.strike(prop, end, direction, shotImpulse(weapon));
  }
  if (from[1] > POOL.water && end.y < POOL.water) {
    const p = end.lerp(
      new Vector3(...from),
      (POOL.water - end.y) / (from[1] - end.y),
    );
    if (
      Math.abs(p.x - POOL.x) < POOL.halfX &&
      Math.abs(p.z - POOL.z) < POOL.halfZ
    )
      props.onSplash?.(p, 2);
  }
}

// Only released and loose bodies are saved. The record is replaced, never
// appended. A new arrival can resume a collapse without replaying old shots.
function snapshot(props: SummitProps) {
  const rows: number[][] = [];
  for (const p of props.bodies()) {
    if (p.broken || p.body.isFixed()) continue;
    const v = p.body.linvel(),
      a = p.body.angvel();
    const q = p.rotation;
    const row = [
      p.data.physicsProp,
      p.position.x,
      p.position.y,
      p.position.z,
      q.x,
      q.y,
      q.z,
      q.w,
      v.x,
      v.y,
      v.z,
      a.x,
      a.y,
      a.z,
    ].map((x) => Math.round(x * 10000) / 10000);
    // Retain the existing pose format for intact bodies. A dislocated
    // joint needs its new range even when resting near the original stop.
    if (p.hinge?.dislocated) row.push(1);
    rows.push(row);
  }
  return rows;
}

function restore(
  props: SummitProps,
  rows: unknown,
  held: number,
  includeLab: boolean,
) {
  if (!Array.isArray(rows) || rows.length > 3 * props.parts.length) return;
  for (const row of rows) {
    if (
      !Array.isArray(row) ||
      (row.length !== 14 && !(row.length === 15 && row[14] === 1)) ||
      !Number.isSafeInteger(row[0]) ||
      !row.every((v, i) => i === 0 || (Number.isFinite(v) && Math.abs(v) < 200))
    )
      continue;
    const [id, x, y, z, qx, qy, qz, qw, vx, vy, vz, ax, ay, az] = row;
    const p = props.part(id);
    if (
      !p ||
      p.broken ||
      (!includeLab && props.sourceId(id) >= props.labStart) ||
      Math.abs(Math.hypot(qx, qy, qz, qw) - 1) > 0.01
    )
      continue;
    if (p.hinge) p.hinge.dislocated = row[14] === 1;
    if (id === held) continue;
    if (p.anchor && p.body.isFixed()) props.release(p.anchor);
    const position = new Vector3(x, y, z);
    const rotation = new Quaternion(qx, qy, qz, qw).normalize();
    // Keep the local simulation when poses are already in agreement.
    if (
      position.distanceToSquared(p.position) < 0.0004 &&
      Math.abs(rotation.dot(p.rotation)) > 0.9999 &&
      new Vector3(vx, vy, vz).distanceToSquared(p.body.linvel()) < 0.01
    )
      continue;
    p.body.setTranslation(position, true);
    p.body.setRotation(rotation, true);
    p.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    p.body.setAngvel({ x: ax, y: ay, z: az }, true);
    p.previous.copy(p.position.copy(position));
    p.before.copy(p.rotation.copy(rotation));
  }
}

export class PropSession {
  readonly props: SummitProps;
  private shared: ISharedWorld | null;
  private me: number;
  private epoch: string;
  private stop: (() => void)[] = [];
  private remote = new Map<
    number,
    { id: number; target: Vector3; ticks: number }
  >();
  private ticks = 0;
  private sequence = 0;
  private moving = false;
  private dirty = false;
  private resetPending = false;
  private redraw = false;
  private hand: { current: HeldProp | null };
  get held() {
    return this.hand.current?.id ?? -1;
  }
  constructor(
    props: SummitProps,
    shared: ISharedWorld | null,
    me: number,
    hand: { current: HeldProp | null } = { current: null },
  ) {
    this.hand = hand;
    this.props = props;
    this.shared = shared;
    this.me = me;
    this.epoch = shared?.epoch(LAB_SCOPE) ?? "";
    if (!shared) return;
    const checkReset = () => {
      const epoch = shared.epoch(LAB_SCOPE);
      if (epoch !== this.epoch) {
        this.epoch = epoch;
        this.resetPending = true;
      }
    };
    const receive = () => {
      checkReset();
      const record = shared.records<SessionRecord>(checkpoints).get(0);
      if (record && (this.ticks === 0 || record.owner !== this.me)) {
        if (this.resetPending) this.rebuild();
        restore(
          this.props,
          record.rows,
          this.held,
          record.labEpoch === this.epoch,
        );
      }
    };
    const onImpact = (cue: SessionRecord, local: boolean) => {
      // Props and lab surfaces are reset together. Fixed surfaces elsewhere
      // do not carry a lab epoch and have no physical impulse to apply.
      if (cue.labEpoch !== undefined) {
        if (cue.labEpoch !== this.epoch || this.resetPending) return;
        impact(this.props, cue, shared, this.me, local);
      } else if (cue.prop !== undefined) return;
      const { id, weapon, normal, prop, localPoint, to } = cue;
      if (
        typeof id !== "string" ||
        cue.explosion ||
        cue.kind === "melee" ||
        !isWeapon(weapon) ||
        !point(normal) ||
        !point(to)
      )
        return;
      if (prop === undefined) {
        if (cue.surface !== undefined && !isImpactSurface(cue.surface)) return;
        this.props.mark(
          id,
          new Vector3(...to),
          new Vector3(...normal),
          cue.surface,
          stoneImpact(weapon).fracture,
        );
      } else {
        if (
          typeof prop !== "number" ||
          !Number.isInteger(prop) ||
          !point(localPoint)
        )
          return;
        const p = this.props.part(prop);
        const local = new Vector3(...localPoint);
        if (
          !p ||
          p.model === "explosive" ||
          p.data.panels ||
          local.lengthSq() > 5
        )
          return;
        this.props.mark(
          id,
          local,
          new Vector3(...normal),
          prop,
          stoneImpact(weapon).fracture,
        );
      }
      this.redraw = true;
    };
    // Durable records can arrive as a batch. Loading a checkpoint is silent,
    // while our own transaction must sound even during simulation catch-up.
    const recent = (owner: number, time: number, ownWrite: boolean) =>
      (ownWrite && owner === this.me) ||
      ownerAge(networkTime() / 1000, time, shared.offsetMs(owner)) < 1;
    const receiveBlasts = (live: boolean, ownWrite = false) => {
      checkReset();
      for (const [id, { origin, vent, owner, time }] of shared.records(
        LAB_SCOPE,
      )) {
        if (
          !point(origin) ||
          !point(vent) ||
          typeof owner !== "number" ||
          typeof time !== "number" ||
          !Number.isFinite(time)
        )
          continue;
        if (this.resetPending) this.rebuild();
        // Same burst on every peer, different even for simultaneous drums
        // or a fresh shot in the same spot after a reset.
        const blast = {
          id,
          origin: new Vector3(...origin),
          vent: new Vector3(...vent).normalize(),
          seed: (Math.round(time * 1000) ^ Math.imul(id, 0x9e3779b1)) & 0xffff,
        };
        if (props.detonate(blast, live && recent(owner, time, ownWrite))) {
          this.moveGrip(id);
          this.dirty = this.redraw = true;
        }
      }
    };
    const receiveFractures = (live: boolean, ownWrite = false) => {
      checkReset();
      if (this.resetPending) this.rebuild();
      for (const record of shared.records(fractures).values()) {
        const {
          id,
          prop,
          face,
          weapon,
          owner,
          time,
          hit,
          direction,
          labEpoch,
        } = record;
        if (
          typeof prop !== "number" ||
          typeof face !== "number" ||
          typeof id !== "string" ||
          (prop >= this.props.labStart && labEpoch !== this.epoch) ||
          (!isWeapon(weapon) && weapon !== "blast") ||
          typeof owner !== "number" ||
          typeof time !== "number" ||
          !point(hit) ||
          !point(direction)
        )
          continue;
        const root = this.props.parts[prop];
        const panel = root?.data.panels?.[face];
        if (
          !panel ||
          panel.damage >= sheetHealth ||
          panel.hits.some((h) => h.id === id)
        )
          continue;
        const local = new Vector3(...hit);
        const sheet = root.board?.sheet ?? crateFaces[face];
        const uv = local
          .clone()
          .applyQuaternion(sheet.rotation.clone().invert());
        if (
          Math.abs(uv.x) > sheet.outline[2].x + 0.002 ||
          Math.abs(uv.y) > sheet.outline[2].y + 0.002 ||
          Math.abs(uv.z - sheet.offset) > sheet.depth / 2 + 0.002
        )
          continue;
        const original = root.body;
        const struck = root.sheets?.find((s) => s.singleFace === face);
        this.props.damagePanel(
          prop,
          face,
          id,
          local,
          new Vector3(...direction),
          panelDamage[weapon],
          weapon === "blast" ? 15 : shotImpulse(weapon),
          live && recent(owner, time, ownWrite),
          weapon === "blast" ? "blast" : "shot",
        );
        const promoted = original !== root.body;
        if (root.broken || promoted) this.moveGrip(prop);
        if (promoted) {
          this.moveGrip(this.props.sheetId(prop, root.singleFace!), prop);
        } else if (struck && panel.damage >= sheetHealth) {
          this.moveGrip(struck.data.physicsProp);
        }
        if (panel.damage >= sheetHealth) this.dirty = true;
        this.redraw = true;
      }
    };
    // Rebuild the colliders before restoring separate panel poses.
    receiveBlasts(false);
    receiveFractures(false);
    receive();
    this.stop.push(
      shared.subscribe((local) => receiveBlasts(true, local), LAB_SCOPE),
      shared.subscribe((local) => receiveFractures(true, local), fractures),
      shared.subscribe(receive, checkpoints),
      shared.listen(IMPACT_SCOPE, onImpact),
      shared.listen(SHOT_SCOPE, (cue, local) => {
        if (cue.explosion) onImpact(cue, local);
      }),
      shared.listen(field, ({ owner, epoch, prop, target, action, charge }) => {
        if (
          typeof owner !== "number" ||
          owner === this.me ||
          typeof prop !== "number" ||
          !Number.isInteger(prop) ||
          !this.props.canCarry(prop) ||
          (this.props.sourceId(prop) >= this.props.labStart &&
            (epoch !== this.epoch || this.resetPending))
        )
          return;
        if (action === "drop") {
          this.remote.delete(owner);
          if (prop !== this.held) this.props.drop(prop);
          return;
        }
        if (!point(target)) return;
        const v = new Vector3(...target);
        if (action === "launch") {
          if (
            charge !== null &&
            !(typeof charge === "number" && charge >= 0 && charge <= 1)
          )
            return;
          this.remote.delete(owner);
          if (prop !== this.held) this.props.launch(prop, v, charge, owner);
        } else if (action === "pull") {
          this.remote.set(owner, { id: prop, target: v, ticks: 16 });
        }
      }),
    );
  }
  resetLab() {
    if (this.shared) this.shared.reset(LAB_SCOPE);
    else this.resetPending = true;
  }
  // Drop grips on a destroyed sheet and preserve grips on its survivor.
  private moveGrip(from: number, to?: number) {
    if (this.held === from) {
      this.hand.current = null;
      if (to !== undefined) this.grab(to);
    }
    for (const [peer, grip] of this.remote) {
      if (grip.id !== from) continue;
      if (to === undefined) this.remote.delete(peer);
      else grip.id = to;
    }
  }
  private rebuild() {
    if (this.props.sourceId(this.held) >= this.props.labStart)
      this.hand.current = null;
    for (const [owner, remote] of this.remote)
      if (this.props.sourceId(remote.id) >= this.props.labStart)
        this.remote.delete(owner);
    this.props.resetLab();
    this.resetPending = false;
    this.dirty = true;
  }
  private send(
    action: "pull" | "drop" | "launch",
    target?: Vector3,
    charge: number | null = null,
  ) {
    this.shared?.emit(field, {
      id: ++this.sequence,
      owner: this.me,
      epoch: this.epoch,
      prop: this.held,
      action,
      target: target?.toArray(),
      charge,
      time: networkTime() / 1000,
    });
  }
  grab(id: number) {
    if (
      this.hand.current ||
      !this.props.canCarry(id) ||
      (this.resetPending && this.props.sourceId(id) >= this.props.labStart)
    )
      return;
    const held: HeldProp = {
      id,
      drop: () => {
        if (this.hand.current === held) this.drop();
      },
      launch: (direction, charge) => {
        if (this.hand.current !== held) return;
        this.props.launch(id, direction, charge, this.me);
        this.send("launch", direction, charge);
        this.hand.current = null;
      },
    };
    this.hand.current = held;
  }
  drop() {
    if (this.held < 0) return;
    this.props.drop(this.held);
    this.send("drop");
    this.hand.current = null;
  }
  before(target: Vector3) {
    if (this.resetPending) this.rebuild();
    this.ticks++;
    if (this.held >= 0) {
      this.props.pull(this.held, target);
      if (this.ticks % 5 === 0) this.send("pull", target);
    }
    for (const [owner, remote] of this.remote) {
      if (--remote.ticks <= 0) this.remote.delete(owner);
      else if (this.held !== remote.id)
        this.props.pull(remote.id, remote.target);
    }
  }
  after(dt: number, leader: boolean) {
    const moving = this.props.step(dt);
    if (moving) this.dirty = true;
    // One elected peer corrects drift and publishes the final resting pose.
    if (
      this.shared &&
      leader &&
      this.dirty &&
      (this.ticks % 90 === 0 || !moving)
    ) {
      this.shared.setRecord(checkpoints, 0, {
        labEpoch: this.epoch,
        owner: this.me,
        rows: snapshot(this.props),
      });
      this.dirty = false;
    }
    const redraw =
      this.moving || moving || this.props.wood.moving || this.redraw;
    this.redraw = false;
    this.moving = moving;
    return redraw;
  }
  dispose() {
    this.hand.current = null;
    for (const stop of this.stop) stop();
    this.props.dispose();
  }
}
