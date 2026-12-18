import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Raycaster, Vector3 } from "three";
import { beforeAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import { LAB, LAB_SCOPE, POOL } from "@/constants/lab";
import { DEBRIS_COLLISION_GROUPS } from "@/constants/physics";
import { rooms } from "@/level/layout";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import * as Y from "yjs";
import { SharedWorld } from "@/sync/SharedWorld";
import { Simulation } from "@/engine/Simulation";
import { LAB_GUNS, GUNS } from "@/gameplay/equipment";
import { gunRules } from "@/games/firingRange/projectiles";
import { IMPACT_SCOPE, RangeSession } from "@/games/firingRange/RangeSession";
import { rangeCast } from "@/games/firingRange/useRangeRules";
import { crateFaces, crateHalf, sheetHealth } from "@/gameplay/props/crate";
import { createDisplay } from "@/gameplay/props/display";
import type { RoomProbe } from "@/level/reflections";
import { PropSession } from "@/gameplay/props/PropSession";
import { SummitProps } from "@/level/props";
import type { HeldProp } from "@/gameplay/EquipmentBehavior";
import type { Model } from "@/gameplay/props/PropWorld";

let world: RAPIER.World;
let lab: SummitProps;
beforeAll(async () => {
  await RAPIER.init();
});
beforeEach(() => {
  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  for (const room of rooms) {
    for (const {
      center,
      size: [w, h, d],
    } of room.colliders)
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(
          ...center,
        ),
      );
    for (const { vertices, indices } of room.meshColliders)
      world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices));
  }
  lab = new SummitProps(RAPIER, world);
  step(2);
});
let session: PropSession | undefined;
afterEach(() => {
  if (session) session.dispose();
  else lab.dispose();
  session = undefined;
  world.free();
});
function step(ticks: number) {
  for (let i = 0; i < ticks; i++) {
    world.step();
    lab.step(PHYSICS_STEP);
  }
}
const get = (kind: Model) => lab.parts.findIndex((p) => p.model === kind);
const west = new Vector3(-1, 0, 0);
function looseBoards() {
  const boards: RAPIER.RigidBody[] = [];
  world.forEachRigidBody((body) => {
    if (
      body.numColliders() &&
      body.collider(0).collisionGroups() === DEBRIS_COLLISION_GROUPS
    )
      boards.push(body);
  });
  return boards;
}

it("lets individual boards float back up when a crate breaks in the tank", () => {
  step(300);
  const id = lab.parts.findIndex((p) => p.model === "crate" && p.wet);
  lab.damagePanel(
    id,
    5,
    "submerged",
    new Vector3(0.1, -0.38, 0.04),
    new Vector3(0, 1, 0),
    sheetHealth,
    6,
  );
  const boards = looseBoards();
  expect(boards.some((p) => p.translation().y < POOL.water - 0.2)).toBe(true);
  step(200);
  for (const board of boards)
    expect(Math.abs(board.translation().y - POOL.water)).toBeLessThan(0.18);
});

it("keeps a pistol whip blunt and drops a stack when its supports are shot out", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  session = new PropSession(lab, shared, 1);
  const cast = rangeCast(world, RAPIER);
  try {
    step(300);
    const crate = lab.parts[0];
    const from = crate.position.clone().add(new Vector3(0, 0, 1));
    range.shoot(from, new Vector3(0, 0, -1), 1.8, 1, "falcon9", "whip", cast);
    expect(crate.data.panels?.every((p) => p.damage === 0)).toBe(true);
    expect(crate.body.linvel().z).toBeLessThan(0);
    const stack = lab.parts
      .slice(lab.labStart)
      .filter((p) => p.model === "crate");
    const top = stack[5];
    expect(top.body.isSleeping()).toBe(true);
    for (const [i, base] of stack.slice(0, 3).entries()) {
      const eye = base.position.clone().add(new Vector3(2, 0, 0));
      range.update(i + 2, eye, "dragon");
      range.launch(
        "dragon",
        "stack" + i,
        eye,
        eye.clone().addScaledVector(west, 0.3),
        west,
        cast,
      );
      range.advanceBullets(i + 2.1, cast);
      expect(base.data.panels?.[1].damage).toBe(2);
      expect(base.broken).toBe(false);
      for (const [face, sheet] of crateFaces.entries()) {
        lab.damagePanel(
          base.data.physicsProp,
          face,
          "finish",
          sheet.normal.clone().multiplyScalar(crateHalf),
          sheet.normal.clone().negate(),
          sheetHealth,
          6,
        );
      }
      expect(base.broken).toBe(true);
      expect(base.body.isEnabled()).toBe(false);
    }
    for (let i = 0; i < 180; i++) {
      session.before(from);
      world.step();
      session.after(PHYSICS_STEP, true);
    }
    expect(top.position.y).toBeLessThan(1.5);
  } finally {
    range.attach(null, 1, "");
    doc.destroy();
  }
});

it.each(["falcon9", "cmp150", "dragon"] as const)(
  "requires repeated %s hits, opens only one panel and removes the fallen wood after five seconds",
  (weapon) => {
    const doc = new Y.Doc();
    const shared = new SharedWorld(doc);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    session = new PropSession(lab, shared, 1);
    const target = lab.parts[0];
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.25);
    target.body.setRotation(turn, true);
    step(1);
    const shot = new Vector3(0, 0, -1).applyQuaternion(target.rotation);
    const eye = new Vector3(0.14, 0.09, 3)
      .applyQuaternion(target.rotation)
      .add(target.position);
    const cast = rangeCast(world, RAPIER);
    const splinter = vi.fn();
    lab.onSplinter = splinter;
    const count = world.bodies.len();
    const tick = () => {
      session!.before(eye);
      world.step();
      session!.after(PHYSICS_STEP, true);
    };
    try {
      const shots = weapon === "dragon" ? 2 : 4;
      for (let i = 1; i <= shots; i++) {
        range.update(i, eye, weapon);
        range.launch(
          weapon,
          "crate" + i,
          eye,
          eye.clone().addScaledVector(shot, 0.3),
          shot,
          cast,
        );
        expect(target.body.numColliders()).toBe(6);
        range.advanceBullets(i + 0.1, cast);
        if (i < shots) {
          expect(splinter).not.toHaveBeenCalled();
          expect(target.body.numColliders()).toBe(6);
          expect(looseBoards()).toHaveLength(0);
        }
      }
      expect(target.broken).toBe(false);
      expect(target.body.numColliders()).toBe(5);
      expect(lab.parts[1].data.panels?.every((p) => p.damage === 0)).toBe(true);
      expect(lab.canCarry(0)).toBe(true);
      expect(splinter).toHaveBeenCalledTimes(1);
      const hit = splinter.mock.calls[0][0]
        .clone()
        .sub(target.position)
        .applyQuaternion(target.rotation.clone().invert());
      expect(hit.x).toBeCloseTo(0.14);
      expect(hit.z).toBeCloseTo(0.38);
      const boards = looseBoards();
      expect(boards.length).toBeGreaterThan(3);
      expect(
        boards.reduce((sum, b) => sum + b.mass(), target.body.mass()),
      ).toBeCloseTo(8);
      tick();
      // A bullet through the hole hits the back sheet from inside.
      const through: { face?: number } = {};
      expect(cast(eye, shot, 5, through)).toBeGreaterThan(3.2);
      expect(through.face).toBe(2);
      expect(lab.pick(eye, shot)?.id).toBe(0);
      range.update(6, eye, weapon);
      range.launch(
        weapon,
        "through",
        eye,
        eye.clone().addScaledVector(shot, 0.3),
        shot,
        cast,
      );
      range.advanceBullets(6.1, cast);
      expect(target.data.panels?.[2].hits).toHaveLength(1);
      lab.wood.draw(0.5, PHYSICS_STEP);
      expect(lab.wood.group.children.every((mesh) => mesh.visible)).toBe(true);
      for (let i = 1; i < 299; i++) tick();
      expect(lab.wood.group.children).toHaveLength(2);
      for (const b of boards) {
        expect(b.translation().y).toBeGreaterThan(0);
        expect(Math.abs(b.linvel().y)).toBeLessThan(0.1);
      }
      tick();
      expect(lab.wood.group.children).toHaveLength(0);
      expect(world.bodies.len()).toBe(count);
    } finally {
      range.attach(null, 1, "");
      doc.destroy();
    }
  },
);

it("merges two simultaneous rifle hits on one panel and replays neither on resync", () => {
  const a = new Y.Doc(),
    b = new Y.Doc();
  const local = new SharedWorld(a),
    remote = new SharedWorld(b);
  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  session = new PropSession(lab, local, 1);
  const peer = new PropSession(new SummitProps(RAPIER, replica), remote, 2);
  try {
    for (const [owner, shared] of [
      [1, local],
      [2, remote],
    ] as const) {
      shared.emit(IMPACT_SCOPE, {
        owner,
        id: "shot-" + owner,
        labEpoch: shared.epoch(LAB_SCOPE),
        prop: 0,
        face: 0,
        weapon: "dragon",
        from: [14.1, 0.38, -32],
        to: [14.1, 0.38, -35 + crateHalf],
      });
    }
    for (const state of [session, peer])
      expect(state.props.parts[0].body.numColliders()).toBe(6);
    for (let pass = 0; pass < 2; pass++) {
      Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
      Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    }
    for (const state of [session, peer]) {
      expect(state.props.parts[0].body.numColliders()).toBe(5);
      expect(state.props.wood.group.children).toHaveLength(2);
    }
  } finally {
    peer.dispose();
    replica.free();
    b.destroy();
    a.destroy();
  }
});

it("draws damage on the moving shell and restores the original surface on reset", () => {
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  const eye = new Vector3(-6, 1.15, -24.1);
  const id = lab.pick(eye, west)!.id;
  const name = "props:crate:" + id;
  const ray = new Raycaster(eye, west);
  const draw = () => {
    view.draw(lab, 1, -1);
    view.group.updateMatrixWorld();
    return view.group.getObjectByName(name);
  };
  try {
    const original = view.group.getObjectByName("props:crate")!;
    expect(draw()).toBeUndefined();
    const depth = ray.intersectObject(original)[0].distance;
    const point = new Vector3(crateHalf, 0, 0);
    lab.damagePanel(id, 1, "dent", point, west, 2, 6);
    expect(ray.intersectObject(draw()!)[0].distance).toBeCloseTo(depth);
    lab.damagePanel(id, 1, "tear", point, west, 2, 6);
    expect(ray.intersectObject(draw()!)[0].distance).toBeGreaterThan(
      depth + 0.7,
    );
    lab.resetLab();
    expect(draw()).toBeUndefined();
    expect(ray.intersectObject(original)[0].distance).toBeCloseTo(depth);
  } finally {
    view.dispose();
  }
});

it("releases a peer's grip on a shattered lab crate and restores only lab crates on reset", () => {
  const doc = new Y.Doc();
  const remoteDoc = new Y.Doc();
  doc.on("update", (data: Uint8Array) => Y.applyUpdate(remoteDoc, data));
  const shared = new SharedWorld(doc);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  session = new PropSession(lab, shared, 1);
  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const remote = new SharedWorld(remoteDoc);
  const peer = new PropSession(new SummitProps(RAPIER, replica), remote, 2);
  const eye = new Vector3(-6, 1.15, -24.1);
  const id = lab.pick(eye, west)!.id;
  const shoot = (
    index: number,
    face = 1,
    weapon: "falcon9" | "cmp150" | "dragon" = "dragon",
    shotId?: string,
  ) => {
    const crate = lab.parts[index];
    const normal = crateFaces[face].normal
      .clone()
      .applyQuaternion(crate.rotation);
    const to = crate.position.clone().addScaledVector(normal, crateHalf);
    range.effect(to.clone().add(normal), to, weapon, 2, false, shotId, {
      prop: index,
      face,
    });
  };
  try {
    peer.grab(id);
    shoot(id, 1, "falcon9", "first");
    shoot(id, 1, "falcon9", "first");
    shoot(id, 0);
    shoot(id);
    const panel = peer.props.parts[id].data.panels!;
    expect(panel[1].damage).toBe(3);
    expect(panel[0].damage).toBe(2);
    expect(peer.props.wood.group.children).toHaveLength(0);
    shoot(id, 1, "cmp150");
    expect(peer.held).toBe(id);
    expect(peer.props.parts[id].body.numColliders()).toBe(5);
    expect(peer.props.wood.group.children).toHaveLength(2);
    const lateWorld = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const late = new PropSession(new SummitProps(RAPIER, lateWorld), remote, 3);
    try {
      expect(late.props.parts[id].body.numColliders()).toBe(5);
      expect(late.props.parts[id].data.panels![0].damage).toBe(2);
      expect(late.props.wood.group.children).toHaveLength(0);
    } finally {
      late.dispose();
      lateWorld.free();
    }
    for (let face = 0; face < 6; face++) {
      shoot(id, face);
      shoot(id, face);
    }
    expect(peer.held).toBe(-1);
    expect(peer.props.parts[id].broken).toBe(true);
    shoot(0);
    shoot(0);
    session.resetLab();
    for (const state of [session, peer]) {
      state.before(eye);
      expect(state.props.canCarry(id)).toBe(true);
      expect(state.props.parts[id].body.numColliders()).toBe(6);
      expect(state.props.parts[0].body.numColliders()).toBe(5);
      expect(state.props.wood.group.children).toHaveLength(2);
    }
    shoot(id);
    expect(peer.props.parts[id].body.numColliders()).toBe(6);
    shoot(id);
    expect(peer.props.parts[id].body.numColliders()).toBe(5);
  } finally {
    peer.dispose();
    replica.free();
    range.attach(null, 1, "");
    remoteDoc.destroy();
    doc.destroy();
  }
});

it("swings under gravity on a fixed radius and topples a freestanding wall", () => {
  const id = get("pendulum"),
    bob = lab.parts[id],
    pivot = new Vector3(...LAB.pivot);
  const radius = bob.position.distanceTo(pivot);
  const wall = lab.parts.filter((p) => p.model === "brick");
  step(120);
  expect(wall.every((p) => Math.abs(p.position.x + 31.45) < 0.02)).toBe(true);
  lab.strike(id, bob.position, west, 6);
  for (let i = 0; i < 150; i++) {
    step(1);
    expect(bob.position.distanceTo(pivot)).toBeCloseTo(radius, 1);
  }
  expect(
    wall.filter((p) => Math.abs(p.position.x + 31.45) > 0.25).length,
  ).toBeGreaterThan(5);
});
it("breaks a timber support, drops its load and lets the drums float", () => {
  const drum = lab.parts[get("drum")];
  const splash = vi.fn();
  lab.onSplash = splash;
  step(90);
  expect(drum.position.y).toBeCloseTo(2.25, 1);
  const timber = get("timber") + 1;
  lab.strike(timber, lab.parts[timber].position, west, 10);
  step(180);
  expect(drum.position.y).toBeLessThan(1.2);
  drum.body.setTranslation({ x: POOL.x, y: 2, z: -18 }, true);
  drum.body.setLinvel({ x: 0, y: -3, z: 0 }, true);
  step(360);
  expect(splash).toHaveBeenCalled();
  expect(Math.abs(drum.position.y - POOL.water)).toBeLessThan(0.2);
});
it("pulls an unobstructed crate, launches it and imparts angular momentum on an edge hit", () => {
  const eye = new Vector3(-6, 1.15, -24.1);
  const hit = lab.pick(eye, west)!;
  const crate = lab.parts[hit.id];
  expect(crate.model).toBe("crate");
  for (let i = 0; i < 120; i++) {
    lab.pull(hit.id, new Vector3(-8, 2.1, -23));
    step(1);
  }
  expect(crate.position.x).toBeCloseTo(-8, 1);
  lab.launch(hit.id, west);
  expect(crate.body.linvel().x).toBeLessThan(-8);
  lab.strike(
    hit.id,
    crate.position.clone().add(new Vector3(0.38, 0.31, 0)),
    west,
    6,
  );
  expect(crate.body.angvel().z).toBeGreaterThan(0.5);
});
it("lets a jointed dummy fold and cleans up the joint graph on reset", () => {
  const head = get("head");
  lab.strike(head, lab.parts[head].position, west, 10);
  step(150);
  expect(lab.parts[head].position.y).toBeLessThan(1.7);
  expect(
    lab.parts[head].position.distanceTo(lab.parts[get("torso")].position),
  ).toBeLessThan(0.5);
  lab.dispose();
  expect(world.impulseJoints.len()).toBe(0);
  lab = new SummitProps(RAPIER, world);
  expect(lab.parts[head].body.isFixed()).toBe(true);
});
it("comes to rest with a drum and a crate afloat", () => {
  step(400);
  for (const p of lab.parts) {
    expect(p.previous).toEqual(p.position);
    expect(p.before).toEqual(p.rotation);
  }
  expect(
    lab.parts.slice(-2).every((p) => Math.abs(p.position.y - POOL.water) < 0.2),
  ).toBe(true);
  expect(
    lab.parts
      .filter((p) => p.body.isDynamic() && !p.body.isSleeping())
      .map((p) => p.model),
  ).toEqual([]);
});
it("uses the first actual projectile contact, shares the collapse and ignores delayed hits after a reset", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  session = new PropSession(lab, shared, 1);
  const timber = get("timber") + 1;
  const cast = rangeCast(world, RAPIER);
  const eye = new Vector3(-7, 1.25, -18.22);
  const muzzle = eye.clone().addScaledVector(west, 0.4);
  const cue = vi.fn();
  shared.listen(IMPACT_SCOPE, cue);
  const screen = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.02, 1, 1).setTranslation(-9, 1, -18.22),
  );
  step(1);
  range.update(1, eye, "dragon");
  range.launch("dragon", "blocked", eye, muzzle, west, cast);
  range.advanceBullets(1.1, cast);
  expect(cue.mock.calls[0][0].to[0]).toBeCloseTo(-8.98);
  expect(lab.parts[timber].body.isFixed()).toBe(true);
  world.removeCollider(screen, true);
  step(1);
  range.update(2, eye, "dragon");
  range.launch("dragon", "clear", eye, muzzle, west, cast);
  expect(lab.parts[timber].body.isFixed()).toBe(true);
  range.advanceBullets(2.1, cast);
  const shot = cue.mock.calls[1][0];
  expect(shot.prop).toBe(timber);
  expect(lab.parts[timber].body.isDynamic()).toBe(true);
  for (let i = 0; i < 90; i++) {
    session.before(eye);
    world.step();
    session.after(PHYSICS_STEP, true);
  }

  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const peer = new PropSession(new SummitProps(RAPIER, replica), shared, 2);
  try {
    expect(
      peer.props.parts[timber].position.distanceTo(lab.parts[timber].position),
    ).toBeLessThan(0.001);
    expect(peer.props.parts[timber].body.isDynamic()).toBe(true);
    const joints = world.impulseJoints.len();
    peer.resetLab();
    peer.before(eye);
    session.before(eye);
    shared.receive(IMPACT_SCOPE, shot);
    expect(world.impulseJoints.len()).toBe(joints);
    expect(lab.parts[timber].body.isFixed()).toBe(true);
    expect(peer.props.parts[timber].body.isFixed()).toBe(true);
    range.explode(new Vector3(-26, 2.6, -22), 3, undefined);
    expect(lab.parts[get("pendulum")].body.isDynamic()).toBe(true);
    expect(peer.props.parts[get("pendulum")].body.isDynamic()).toBe(true);
  } finally {
    peer.dispose();
    replica.free();
    range.attach(null, 1, "");
    doc.destroy();
  }
});
it("returns only loose lab weapons on a lab reset", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  session = new PropSession(lab, shared, 1);
  const sim = new Simulation();
  sim.install(gunRules(new RangeSession()));
  const guns = [GUNS[0], LAB_GUNS[0], LAB_GUNS[1]].map((gun) => {
    const entity = sim.spawn(gun.id, gun.kind);
    entity.local = true;
    entity.authority = { ownerId: 1, version: 1, sequence: 1 };
    return entity;
  });
  guns[2].held = true;
  sim.step(shared);
  session.resetLab();
  sim.step(shared);
  expect(guns.map((g) => g.respawn)).toEqual([false, true, false]);
  sim.dispose();
  doc.destroy();
});

it("carries the same crate through all three doors and re-grabs it on the court and range floors", () => {
  const id = lab.pick(new Vector3(-6, 1.15, -24.1), west)!.id;
  const crate = lab.parts[id];
  session = new PropSession(lab, null, 1);
  const state = session;
  state.grab(id);
  const target = crate.position.clone();
  function carry(x: number, z: number) {
    const from = crate.position.clone();
    const to = new Vector3(x, 1.65, z);
    const ticks = Math.ceil(from.distanceTo(to) * 12);
    for (let i = 0; i < ticks + 45; i++) {
      target.lerpVectors(from, to, Math.min(1, (i + 1) / ticks));
      state.before(target);
      world.step();
      state.after(PHYSICS_STEP, true);
    }
    expect(state.held).toBe(id);
    expect(crate.position.distanceTo(to)).toBeLessThan(0.04);
  }
  function regrab() {
    state.drop();
    step(100);
    expect(crate.position.y).toBeCloseTo(0.38, 1);
    const eye = crate.position.clone().add(new Vector3(0, 1.3, 2.5));
    const hit = lab.pick(eye, crate.position.clone().sub(eye).normalize());
    expect(hit?.id).toBe(id);
    state.grab(hit!.id);
  }
  carry(-8, -20);
  carry(6, -20);
  regrab();
  carry(6, -5);
  regrab();
  carry(6, -33);
  regrab();
  // A wall still blocks pickup, regardless of which side the crate came from.
  state.drop();
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(1, 2, 0.05).setTranslation(6, 1, -32),
  );
  step(2);
  expect(
    lab.pick(new Vector3(6, 1.6, -31), new Vector3(0, 0, -1)),
  ).toBeUndefined();
});

it("replicates a range pickup, drop and lob, preserving non-lab bodies across a lab reset", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const hand: {
    current: HeldProp | null;
  } = { current: null };
  session = new PropSession(lab, shared, 1, hand);
  const state = session;
  const peer = new PropSession(new SummitProps(RAPIER, replica), shared, 2);
  try {
    const eye = new Vector3(14.1, 1.6, -32);
    const id = lab.pick(eye, new Vector3(0, -1.22, -3).normalize())!.id;
    const local = lab.parts[id].body;
    const remote = peer.props.parts[id].body;
    const target = new Vector3(14.1, 1.7, -34);
    const advance = () => {
      state.before(target);
      peer.before(target);
      world.step();
      replica.step();
      state.after(PHYSICS_STEP, true);
      peer.after(PHYSICS_STEP, false);
    };
    state.grab(id);
    for (let i = 0; i < 100; i++) advance();
    expect(target.distanceTo(remote.translation())).toBeLessThan(0.03);
    peer.resetLab();
    advance();
    expect(state.held).toBe(id);
    expect(local.isValid() && remote.isValid()).toBe(true);
    hand.current!.drop();
    for (let i = 0; i < 6; i++) advance();
    expect(local.linvel().y).toBeLessThan(-0.9);
    expect(remote.linvel().y).toBeCloseTo(local.linvel().y);
    state.grab(id);
    const dir = new Vector3(0, 0.5, -Math.sqrt(0.75));
    hand.current!.launch(dir, 1);
    expect(
      new Vector3().copy(remote.linvel()).distanceTo(local.linvel()),
    ).toBeLessThan(0.001);
    expect(local.linvel().y).toBeCloseTo(8);
    expect(state.held).toBe(-1);
    advance();
    expect(remote.linvel().z).toBeLessThan(-13);
  } finally {
    peer.dispose();
    replica.free();
    doc.destroy();
  }
});
