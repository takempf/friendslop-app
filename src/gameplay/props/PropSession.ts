import { Quaternion, Vector3 } from "three";
import { LAB_SCOPE, POOL } from "@/constants/lab";
import type { ISharedWorld, SessionRecord } from "@/sync/ISharedWorld";
import type { HeldProp } from "@/gameplay/EquipmentBehavior";
import { IMPACT_SCOPE, SHOT_SCOPE } from "@/games/firingRange/RangeSession";
import { WEAPONS } from "@/games/firingRange/weapons";
import type { SummitProps } from "@/level/props";
import { crateFaces, crateHalf, sheetHealth, thickness } from "./crate";

const field = "summit-pull:v2";
const fractures = "summit-wood:v2";
const panelDamage = { falcon9: 1, cmp150: 1, dragon: 2 };
const checkpoints = "summit-props:v1";
function point(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((v) => Number.isFinite(v) && Math.abs(v) < 200)
  );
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
    owner,
    labEpoch,
    kind,
  }: SessionRecord,
  shared: ISharedWorld,
  me: number,
) {
  if (!point(to) || !point(from)) return;
  const end = new Vector3(...to);
  if (explosion) {
    props.blast(end);
    return;
  }
  if (weapon !== "falcon9" && weapon !== "dragon" && weapon !== "cmp150")
    return;
  const direction = end.clone().sub(new Vector3(...from));
  if (typeof prop === "number" && Number.isInteger(prop)) {
    const p = props.parts[prop];
    if (p?.model === "crate" && kind !== "melee") {
      // Record only confirmed ballistic contacts. The collider identifies
      // the sheet even when the shot entered through an existing hole.
      if (owner === me && typeof face === "number" && typeof id === "string") {
        const panel = p.data.panels?.[face];
        if (
          !panel ||
          panel.damage >= sheetHealth ||
          panel.hits.some((h) => h.id === id)
        )
          return;
        const inverse = p.rotation.clone().invert();
        const hit = end.clone().sub(p.position).applyQuaternion(inverse);
        // Reserve up to four slots per sheet per 32-bit Yjs client. Two
        // simultaneous shooters cannot overwrite one another's damage.
        const slot =
          (prop * crateFaces.length + face) * sheetHealth + panel.hits.length;
        shared.setRecord(fractures, slot * 2 ** 32 + me, {
          id,
          owner,
          labEpoch,
          prop,
          face,
          weapon,
          time: Date.now() / 1000,
          hit: hit.toArray(),
          direction: direction
            .clone()
            .normalize()
            .applyQuaternion(inverse)
            .toArray(),
        });
      }
    } else props.strike(prop, end, direction, 4 + WEAPONS[weapon].impulse);
  }
  if (from[1] > POOL.water && end.y < POOL.water) {
    const p = end.addScaledVector(
      direction,
      (POOL.water - end.y) / direction.y,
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
  for (const [i, p] of props.parts.entries()) {
    if (p.broken || p.body.isFixed()) continue;
    const v = p.body.linvel(),
      a = p.body.angvel();
    const q = p.rotation;
    rows.push(
      [
        i,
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
      ].map((x) => Math.round(x * 10000) / 10000),
    );
  }
  return rows;
}

function restore(
  props: SummitProps,
  rows: unknown,
  held: number,
  includeLab: boolean,
) {
  if (!Array.isArray(rows) || rows.length > props.parts.length) return;
  for (const row of rows) {
    if (
      !Array.isArray(row) ||
      row.length !== 14 ||
      !row.every((v) => Number.isFinite(v) && Math.abs(v) < 200)
    )
      continue;
    const [id, x, y, z, qx, qy, qz, qw, vx, vy, vz, ax, ay, az] = row;
    const p = props.parts[id];
    if (
      !p ||
      p.broken ||
      (!includeLab && id >= props.labStart) ||
      id === held ||
      Math.abs(Math.hypot(qx, qy, qz, qw) - 1) > 0.01
    )
      continue;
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
    const onImpact = (cue: SessionRecord) => {
      if (cue.labEpoch === this.epoch && !this.resetPending)
        impact(this.props, cue, shared, this.me);
    };
    const receiveFractures = (live: boolean) => {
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
          (weapon !== "falcon9" &&
            weapon !== "cmp150" &&
            weapon !== "dragon") ||
          typeof owner !== "number" ||
          typeof time !== "number" ||
          !point(hit) ||
          !point(direction)
        )
          continue;
        const panel = this.props.parts[prop]?.data.panels?.[face];
        if (
          !panel ||
          panel.damage >= sheetHealth ||
          panel.hits.some((h) => h.id === id)
        )
          continue;
        const local = new Vector3(...hit);
        const sheet = crateFaces[face];
        const uv = local
          .clone()
          .applyQuaternion(sheet.rotation.clone().invert());
        if (
          Math.abs(uv.x) > sheet.outline[2].x + 0.002 ||
          Math.abs(uv.y) > sheet.outline[2].y + 0.002 ||
          uv.z < crateHalf - thickness - 0.002 ||
          uv.z > crateHalf + 0.002
        )
          continue;
        const age = Date.now() / 1000 - time - shared.offsetMs(owner) / 1000;
        this.props.damagePanel(
          prop,
          face,
          id,
          local,
          new Vector3(...direction),
          panelDamage[weapon],
          4 + WEAPONS[weapon].impulse,
          live && Math.abs(age) < 1,
        );
        if (this.props.parts[prop].broken) {
          if (prop === this.held) this.hand.current = null;
          for (const [peer, grip] of this.remote)
            if (grip.id === prop) this.remote.delete(peer);
        }
        this.redraw = true;
      }
    };
    receive();
    receiveFractures(false);
    this.stop.push(
      shared.subscribe(checkReset, LAB_SCOPE),
      shared.subscribe(receive, checkpoints),
      shared.subscribe(() => receiveFractures(true), fractures),
      shared.listen(IMPACT_SCOPE, onImpact),
      shared.listen(SHOT_SCOPE, (cue) => {
        if (cue.explosion) onImpact(cue);
      }),
      shared.listen(field, ({ owner, epoch, prop, target, action, charge }) => {
        if (
          typeof owner !== "number" ||
          owner === this.me ||
          typeof prop !== "number" ||
          !Number.isInteger(prop) ||
          !this.props.canCarry(prop) ||
          (prop >= this.props.labStart &&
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
  private rebuild() {
    if (this.held >= this.props.labStart) this.hand.current = null;
    for (const [owner, remote] of this.remote)
      if (remote.id >= this.props.labStart) this.remote.delete(owner);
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
      time: Date.now() / 1000,
    });
  }
  grab(id: number) {
    if (
      this.hand.current ||
      !this.props.canCarry(id) ||
      (this.resetPending && id >= this.props.labStart)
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
      (this.ticks % 90 === 0 || (!moving && this.moving))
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
