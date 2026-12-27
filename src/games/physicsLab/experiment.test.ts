import RAPIER from "@dimforge/rapier3d-compat";
import {
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Vector3,
} from "three";
import { facilityView } from "@/world/summit/architecture/visibility";
import {
  beforeAll,
  beforeEach,
  afterEach,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import {
  BARREL_RAMP,
  BLAST_BAY,
  DROP_SLOTS,
  LAB,
  LAB_SCOPE,
  PEGS,
  POOL,
} from "@/constants/lab";
import { DEBRIS_COLLISION_GROUPS } from "@/constants/physics";
import { RANGE } from "@/constants/range";
import { COURT, RACK_CENTERS, RACK_LINTEL } from "@/constants/basketball";
import { rooms } from "@/world/summit/layout";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import * as Y from "yjs";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { Simulation } from "@/engine/simulation/Simulation";
import { LAB_GUNS, GUNS } from "@/gameplay/equipment/equipment";
import { gunRules } from "@/games/firingRange/ballistics/projectiles";
import { IMPACT_SCOPE } from "@/gameplay/impacts/events";
import { RangeSession } from "@/games/firingRange/RangeSession";
import { rangeCast } from "@/games/firingRange/useRangeRules";
import { holeSpan } from "@/gameplay/impacts/bulletHoles";
import { breakSpan } from "@/gameplay/impacts/stoneBreaks";
import type { Contact } from "@/games/firingRange/ballistics/ballistics";
import { impactRef } from "@/gameplay/impacts/impactSurface";
import {
  crateFaces,
  crateHalf,
  sheetHealth,
  thickness,
} from "@/gameplay/props/crate";
import { createDisplay } from "@/gameplay/props/display";
import { propGeometry } from "@/gameplay/props/models";
import type { RoomProbe } from "@/world/summit/materials/reflections";
import { PropSession } from "@/gameplay/props/PropSession";
import { SummitProps } from "@/world/summit/props";
import type { HeldProp } from "@/gameplay/equipment/EquipmentBehavior";
import type { Model } from "@/gameplay/props/propBodies";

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
      finish,
    } of room.colliders)
      impactRef(finish)(
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(
            ...center,
          ),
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
function breakFace(id: number, face: number) {
  const { normal } = crateFaces[face];
  lab.damagePanel(
    id,
    face,
    "break-" + face,
    normal.clone().multiplyScalar(crateHalf),
    normal.clone().negate(),
    sheetHealth,
    6,
    false,
  );
}

it("lets a cantilever sag under its own weight and bend further under load", () => {
  const crate = lab.parts
    .slice(lab.labStart)
    .filter((p) => p.model === "crate")[5];
  const id = crate.data.physicsProp;
  const joints = world.impulseJoints.len();
  for (const face of [0, 2]) breakFace(id, face);
  step(90);
  expect(world.impulseJoints.len()).toBe(joints);
  const initial = crate.position.y + crateHalf;
  breakFace(id, 1);
  expect(world.impulseJoints.len()).toBe(joints + 2);
  const side = lab.part(lab.sheetId(id, 3))!;
  const top = lab.part(lab.sheetId(id, 4))!;
  const at = (part: typeof crate, x: number, y: number) =>
    new Vector3(x, y, 0).applyQuaternion(part.rotation).add(part.position);
  const edge = () => at(top, crateHalf, crateHalf);
  step(240);
  const rest = edge().y;
  expect(initial - rest).toBeGreaterThan(0.05);
  expect(initial - rest).toBeLessThan(0.12);
  expect(crate.rotation.angleTo(side.rotation)).toBeGreaterThan(0.025);
  expect(side.rotation.angleTo(top.rotation)).toBeGreaterThan(0.025);
  expect(top.body.isSleeping()).toBe(true);

  top.body.addForceAtPoint(new Vector3(0, -6, 0), edge(), true);
  step(180);
  expect(edge().y).toBeLessThan(rest - 0.03);
  const joint = crateHalf - thickness / 2;
  for (const [part, y] of [
    [crate, -joint],
    [top, joint],
  ] as const) {
    expect(at(side, -joint, y).distanceTo(at(part, -joint, y))).toBeLessThan(
      0.002,
    );
  }
  top.body.resetForces(true);
  top.body.resetTorques(true);
  step(240);
  expect(edge().y).toBeCloseTo(rest, 2);
  lab.resetLab();
  expect(world.impulseJoints.len()).toBe(joints);
});

it("lets the lid of a sleeping crate fall onto its base when the last side gives way", () => {
  step(300);
  const base = lab.parts[0];
  const above = base.position.clone().add(new Vector3(0, 2, 0));
  const down = new Vector3(0, -1, 0);
  expect(base.body.isSleeping()).toBe(true);
  for (const i of [0, 2, 1]) breakFace(0, i);
  step(90);
  const height = () => above.y - lab.pick(above, down)!.distance;
  expect(height()).toBeLessThan(0.74);
  expect(height()).toBeGreaterThan(0.65);
  breakFace(0, 3);
  step(10);
  expect(height()).toBeLessThan(0.7);
  expect(height()).toBeGreaterThan(0.35);
  step(180);
  expect(height()).toBeCloseTo(0.036, 2);
  expect(base.body.numColliders()).toBe(1);
  expect(lab.pick(above, down)!.id).not.toBe(0);
});

it("drops the load above disconnected lids in the lab stack and removes the loose sheets on reset", () => {
  step(300);
  const n = world.bodies.len();
  const stack = lab.parts
    .slice(lab.labStart)
    .filter((p) => p.model === "crate");
  const top = stack[5];
  expect(top.body.isSleeping()).toBe(true);
  for (const p of stack.slice(3, 5))
    for (const face of [1, 3, 2, 0]) breakFace(p.data.physicsProp, face);
  expect(world.bodies.len()).toBe(n + 2);
  step(240);
  expect(top.position.y).toBeLessThan(1.25);
  lab.resetLab();
  expect(world.bodies.len()).toBe(n);
});

it.each([
  [0, 2],
  [1, 3],
  [4, 5],
])(
  "separates opposing sheets %i and %i with their own mass and tangential velocity",
  (a, b) => {
    const crate = lab.parts[0];
    const cuts = crateFaces.map((_, i) => i).filter((i) => i !== a && i !== b);
    const last = cuts.pop()!;
    const brace = cuts.pop()!;
    for (const i of cuts) breakFace(0, i);
    crate.body.setTranslation(new Vector3(0, 3, 0), true);
    crate.body.setRotation(new Quaternion().setFromAxisAngle(west, 0.86), true);
    crate.body.setLinvel(new Vector3(0.1, -1, 0), true);
    crate.body.setAngvel(new Vector3(1, 2, 3), true);
    step(1);
    const expected = [a, b].map((i) => {
      const panel = world.getCollider(crate.data.panels![i].handle);
      return {
        center: panel.translation(),
        mass: panel.mass(),
        velocity: crate.body.velocityAtPoint(panel.translation()),
      };
    });
    breakFace(0, brace);
    breakFace(0, last);
    for (const [i, part] of [crate.sheets![0], crate].entries()) {
      const { center, mass, velocity } = expected[i];
      expect(part.body.numColliders()).toBe(1);
      expect(part.body.mass()).toBeCloseTo(mass);
      expect(
        new Vector3().copy(part.body.worldCom()).distanceTo(center),
      ).toBeLessThan(0.001);
      expect(
        new Vector3().copy(part.body.linvel()).distanceTo(velocity),
      ).toBeLessThan(0.001);
    }
  },
);

it("keeps the first detached sheet at its world-v12 network ID", () => {
  // Adding even one prop changes sheet IDs and requires a new room version.
  for (const face of [1, 2, 3]) breakFace(0, face);
  expect(lab.sheetId(0, 0)).toBe(239);
  expect(lab.part(239)?.singleFace).toBe(0);
});

it("keeps two sheets fastened when they share an edge", () => {
  const joints = world.impulseJoints.len();
  for (const face of [0, 1, 4]) breakFace(0, face);
  const p = lab.parts[0];
  // A third sheet joining both sides still braces this corner.
  expect(p.body.numColliders()).toBe(3);
  expect(world.impulseJoints.len()).toBe(joints);
  breakFace(0, 2);
  expect(world.impulseJoints.len()).toBe(joints + 1);
  expect(p.sheets).toHaveLength(1);
  step(180);
  const other = p.sheets![0];
  expect(other.position.distanceTo(p.position)).toBeLessThan(0.1);
  breakFace(0, 3);
  expect(world.impulseJoints.len()).toBe(joints);
});

it("throws all fastened sheets together and leaves the base behind after the last seam breaks", () => {
  for (const face of [0, 1, 2]) breakFace(0, face);
  const base = lab.parts[0].body;
  const lid = lab.sheetId(0, 4);
  const top = lab.part(lid)!.body;
  const up = new Vector3(0, 1, 0);
  lab.launch(lid, up);
  expect(top.linvel().y).toBeGreaterThan(9);
  expect(base.linvel().y).toBe(top.linvel().y);
  lab.drop(lid);
  breakFace(0, 3);
  lab.launch(lid, up);
  expect(top.linvel().y).toBeGreaterThan(9);
  expect(base.linvel().y).toBe(0);
});

it("pushes and spins a loose crate on both damaging and panel-breaking shots", () => {
  const crate = lab.parts[0];
  step(180);
  const start = crate.position.clone();
  const fire = (key: string) =>
    lab.damagePanel(
      0,
      0,
      key,
      new Vector3(0.14, 0.06, crateHalf),
      new Vector3(0, 0, -1),
      2,
      12.1,
    );
  expect(fire("first")).toBe(true);
  const kick = crate.body.linvel().z;
  expect(kick).toBeLessThan(-1);
  expect(crate.body.angvel().y).toBeGreaterThan(0.5);
  expect(fire("first")).toBe(false);
  expect(crate.body.linvel().z).toBe(kick);
  expect(crate.body.numColliders()).toBe(6);
  step(120);
  expect(start.z - crate.position.z).toBeGreaterThan(0.045);
  const direction = new Vector3(0, 0, -1).applyQuaternion(crate.rotation);
  expect(fire("second")).toBe(true);
  expect(crate.body.numColliders()).toBe(5);
  expect(direction.dot(crate.body.linvel())).toBeGreaterThan(0.5);
  expect(crate.body.angvel().y).toBeGreaterThan(0.2);
});

it.each(["lid", "base"])(
  "renders and syncs a carried lid when the %s is shot out",
  (destroy) => {
    const doc = new Y.Doc();
    onTestFinished(() => doc.destroy());
    const shared = new SharedWorld(doc);
    session = new PropSession(lab, shared, 1);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    const view = createDisplay(lab, {
      uniforms: {},
      floor: null,
    } as unknown as RoomProbe);
    const crate = lab.parts[0];
    const above = crate.position.clone().add(new Vector3(0, 2, 0));
    const down = new Vector3(0, -1, 0);
    const cast = rangeCast(world, RAPIER);
    const tick = (n: number, target = above) => {
      for (let i = 0; i < n; i++) {
        session!.before(target);
        world.step();
        session!.after(PHYSICS_STEP, true);
      }
    };
    const shoot = (from: Vector3, direction: Vector3) => {
      const contact: Contact = {};
      const d = cast(from, direction, 4, contact)!;
      range.effect(
        from,
        from.clone().addScaledVector(direction, d),
        "dragon",
        1,
        false,
        undefined,
        contact,
      );
      return contact;
    };
    try {
      for (const [face, { normal }] of crateFaces.slice(0, 4).entries()) {
        const from = crate.position
          .clone()
          .addScaledVector(normal, crateHalf + 0.02);
        for (let i = 0; i < 2; i++)
          expect(shoot(from, normal.clone().negate())).toMatchObject({
            surface: "plywood",
            prop: face === 3 ? lab.sheetId(0, face) : 0,
            face,
          });
      }
      // Isolate gravity and pickup from the lateral kick of eight shots
      // fired before the first step. Keep both sheets under the same ray.
      for (const id of [0, lab.sheetId(0, 4)]) {
        lab.drop(id);
        lab.part(id)!.body.setAngvel(new Vector3(), true);
      }
      tick(360);
      const lid = lab.pick(above, down)!.id;
      expect(lid).not.toBe(0);
      view.draw(lab, 1, -1);
      view.group.updateMatrixWorld();
      const ray = new Raycaster(above, down);
      const visible = ray.intersectObject(
        view.group.getObjectByName("props:crate:" + lid)!,
      );
      expect(visible[0].point.y).toBeCloseTo(0.036, 2);
      expect(
        ray.intersectObject(view.group.getObjectByName("props:crate:0")!)[0]
          .point.y,
      ).toBeCloseTo(0.018, 2);

      session.grab(lid);
      const target = above.clone().addScaledVector(down, 0.8);
      tick(90, target);
      expect(target.distanceTo(lab.part(lid)!.body.worldCom())).toBeLessThan(
        0.02,
      );
      expect(crate.body.worldCom().y).toBeLessThan(0.02);
      const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      const late = new PropSession(new SummitProps(RAPIER, replica), shared, 2);
      try {
        expect(
          target.distanceTo(late.props.part(lid)!.body.worldCom()),
        ).toBeLessThan(0.02);
        expect(late.props.wood.group.children).toHaveLength(0);
        const hit = {
          surface: "plywood",
          prop: destroy === "lid" ? lid : 0,
          face: destroy === "lid" ? 4 : 5,
        };
        const eye =
          destroy === "lid" ? above : above.clone().addScaledVector(down, 1.9);
        expect(shoot(eye, down)).toMatchObject(hit);
        expect(late.props.parts[0].data.panels![hit.face].damage).toBe(2);
        expect(shoot(eye, down)).toMatchObject(hit);
        expect(session.held).toBe(destroy === "lid" ? -1 : 0);
        expect(late.props.part(lid)).toBeUndefined();
        view.draw(lab, 1, -1);
        expect(
          view.group.getObjectByName("props:crate:" + lid),
        ).toBeUndefined();
        tick(2, target);
        const remaining = lab.pick(above, down)!;
        expect(remaining.id).toBe(0);
        expect(above.y - remaining.distance).toBeCloseTo(
          destroy === "lid" ? 0.018 : target.y,
          1,
        );
      } finally {
        late.dispose();
        replica.free();
      }
    } finally {
      range.attach(null, 1, "");
      view.dispose();
    }
  },
);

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

it("keeps the first plywood puncture unchanged when a stronger shot hits the same sheet", () => {
  const panels = lab.parts[0].data.panels!;
  const shoot = (x: number, damage: number) =>
    lab.damagePanel(
      0,
      0,
      String(x),
      new Vector3(x, 0, crateHalf),
      new Vector3(0, 0, -1),
      damage,
      6,
      false,
    );
  function firstHole() {
    const geometry = propGeometry("crate", panels);
    const positions = geometry.attributes.position;
    const vertices = [];
    for (let i = 0; i < positions.count; i++) {
      const v = new Vector3().fromBufferAttribute(positions, i);
      if (
        v.z > crateHalf + 0.0003 &&
        Math.abs(v.x + 0.13) < 0.06 &&
        Math.abs(v.y) < 0.1
      )
        vertices.push(v);
    }
    geometry.dispose();
    return vertices;
  }
  shoot(-0.13, 1);
  const first = firstHole();
  expect(first.length).toBeGreaterThan(0);
  expect(
    Math.max(...first.map((v) => v.x)) - Math.min(...first.map((v) => v.x)),
  ).toBeGreaterThan(0.045);
  shoot(0.18, 2);
  expect(panels[0].damage).toBe(3);
  expect(firstHole()).toEqual(first);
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
    const impacts = vi.fn();
    const stop = shared.listen(IMPACT_SCOPE, impacts);
    onTestFinished(stop);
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
        if (i === 1) {
          const cue = impacts.mock.calls[0][0];
          expect(cue).toMatchObject({ surface: "plywood", face: 0 });
          expect(new Vector3(...cue.worldNormal).dot(shot)).toBeCloseTo(-1, 5);
          expect(new Vector3(...cue.incoming).dot(shot)).toBeCloseTo(1, 4);
          expect(shot.dot(target.body.linvel())).toBeGreaterThan(0.5);
        }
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
      expect(lab.marks.size).toBe(0);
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
  const eye = new Vector3(-12, 1.15, -26.1);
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
  const eye = new Vector3(-12, 1.15, -26.1);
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
  expect(
    wall.every((p) => Math.abs(p.position.x - (LAB.pivot[0] - 1.45)) < 0.02),
  ).toBe(true);
  lab.strike(id, bob.position, west, 6);
  for (let i = 0; i < 150; i++) {
    step(1);
    expect(bob.position.distanceTo(pivot)).toBeCloseTo(radius, 1);
  }
  expect(
    wall.filter((p) => Math.abs(p.position.x - (LAB.pivot[0] - 1.45)) > 0.25)
      .length,
  ).toBeGreaterThan(5);
});
it("breaks a timber support, drops its load and lets the drums float", () => {
  const drum = lab.parts[get("drum")];
  const splash = vi.fn();
  lab.onSplash = splash;
  step(400);
  expect(drum.position.y).toBeCloseTo(2.25, 1);
  const timber = get("timber");
  const leg = lab.parts[timber];
  expect(drum.body.isSleeping()).toBe(true);
  const hit = new Vector3(0.12, -0.1, 0);
  lab.damagePanel(timber, 0, "first", hit, west, 2, 10);
  step(30);
  expect(leg.broken).toBe(false);
  expect(drum.position.y).toBeCloseTo(2.25, 1);
  lab.damagePanel(timber, 0, "second", hit, west, 2, 10);
  expect(leg.broken).toBe(true);
  expect(leg.body.numColliders()).toBe(0);
  expect(lab.parts[get("shelf")].body.isSleeping()).toBe(false);
  step(180);
  expect(lab.parts[get("shelf")].position.y).toBeLessThan(1.3);
  expect(drum.position.y).toBeLessThan(1.2);
  drum.body.setTranslation({ x: POOL.x, y: 2, z: -18 }, true);
  drum.body.setLinvel({ x: 0, y: -3, z: 0 }, true);
  step(360);
  expect(splash).toHaveBeenCalled();
  expect(Math.abs(drum.position.y - POOL.water)).toBeLessThan(0.2);
});
it.each(["shelf", "bearer"] as const)(
  "shoots the exposed edge of a %s, releases its fixings and restores the deck on reset",
  (model) => {
    const doc = new Y.Doc();
    const shared = new SharedWorld(doc);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    session = new PropSession(lab, shared, 1);
    onTestFinished(() => {
      range.attach(null, 1, "");
      doc.destroy();
    });
    step(300);
    const planks = lab.parts
      .filter((p) => p.model === "shelf")
      .sort((a, b) => b.position.x - a.position.x);
    expect(planks).toHaveLength(5);
    const target = model === "shelf" ? planks[0] : lab.parts[get("bearer")];
    const id = target.data.physicsProp;
    const eye = target.position.clone().add(new Vector3(1.5, 0, 0));
    const cast = rangeCast(world, RAPIER);
    function shoot(time: number) {
      range.update(time, eye, "dragon");
      range.launch(
        "dragon",
        "edge" + time,
        eye,
        eye.clone().addScaledVector(west, 0.2),
        west,
        cast,
      );
      range.advanceBullets(time + 0.1, cast);
      step(8);
    }
    shoot(1);
    const pins = model === "shelf" ? 2 : 6;
    expect(target.board!.pins.size).toBe(pins);
    const panels = target.data.panels!;
    expect(panels[0].damage).toBe(2);
    const geometry = propGeometry(model, panels);
    geometry.computeBoundingBox();
    // The shelf exposes a long edge and the crossbeam exposes its end grain.
    // Both face the player along the board's local -Y axis.
    expect(geometry.boundingBox!.min.y).toBeCloseTo(
      panels[0].hits[0].point.y - 0.0005,
      4,
    );
    geometry.dispose();
    shoot(2);
    expect(target.broken).toBe(true);
    expect(target.board!.pins.size).toBe(0);
    expect(target.body.numColliders()).toBe(0);
    expect(lab.wood.movingFragments).toBeGreaterThan(1);
    expect(planks[1].data.panels![0].damage).toBe(0);
    expect(planks[1].board!.pins.size).toBe(model === "shelf" ? 2 : 1);
    step(120);
    if (model === "shelf") {
      expect(lab.parts[get("drum")].position.y).toBeCloseTo(2.25, 1);
    } else {
      expect(planks[0].position.y).toBeLessThan(1.3);
    }
    lab.resetLab();
    expect(lab.parts[id].board!.pins.size).toBe(pins);
    expect(lab.parts[id].data.panels![0].damage).toBe(0);
    expect(lab.wood.movingFragments).toBe(0);
  },
);
it("pulls an unobstructed crate, launches it and imparts angular momentum on an edge hit", () => {
  const eye = new Vector3(-12, 1.15, -26.1);
  const hit = lab.pick(eye, west)!;
  const crate = lab.parts[hit.id];
  expect(crate.model).toBe("crate");
  for (let i = 0; i < 120; i++) {
    lab.pull(hit.id, new Vector3(-14, 2.1, -25));
    step(1);
  }
  expect(crate.position.x).toBeCloseTo(-14, 1);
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
it("relaxes unloaded joints into a bent pose without driving the body through space", () => {
  world.gravity = new Vector3();
  lab.release("dummy");
  const parts = lab.parts.filter((p) => p.anchor === "dummy");
  for (const p of parts)
    p.body.setTranslation(p.position.clone().add(new Vector3(0, 3, 0)), true);
  function center() {
    const point = new Vector3();
    let mass = 0;
    for (const { body } of parts) {
      point.addScaledVector(body.worldCom(), body.mass());
      mass += body.mass();
    }
    return point.divideScalar(mass);
  }
  const start = center();
  step(300);
  expect(center().distanceTo(start)).toBeLessThan(0.01);
  expect(parts.every((p) => p.body.isSleeping())).toBe(true);
  function bend(upper: Model, lower: Model) {
    const a = lab.parts[get(upper)].rotation;
    const b = lab.parts[get(lower)].rotation;
    const q = a.clone().invert().multiply(b);
    return 2 * Math.atan2(q.z, q.w);
  }
  expect(bend("arm", "forearm")).toBeGreaterThan(0.4);
  expect(bend("arm", "forearm")).toBeLessThan(1.1);
  expect(bend("leg", "shin")).toBeLessThan(-0.35);
  expect(bend("leg", "shin")).toBeGreaterThan(-1);

  // A sharp twist wakes the body, but the head cannot spin freely.
  const head = lab.parts[get("head")];
  const torso = lab.parts[get("torso")];
  head.body.applyTorqueImpulse(new Vector3(0, 1.5, 0), true);
  const yaw = () => {
    const q = torso.rotation.clone().invert().multiply(head.rotation);
    return 2 * Math.asin(Math.abs(q.y));
  };
  // The spring brakes the twist before the 1.15 radian safety stop.
  step(1);
  const initial = yaw();
  step(1);
  let peak = yaw();
  expect(peak).toBeGreaterThan(initial);
  expect(peak - initial).toBeLessThan(initial * 0.5);
  for (let i = 2; i < 90; i++) {
    step(1);
    peak = Math.max(peak, yaw());
  }
  expect(peak).toBeGreaterThan(0.5);
  expect(peak).toBeLessThan(1.15);
  expect(yaw()).toBeLessThan(0.15);
});

it.each([1, -1])(
  "sweeps arms away from a blast on side %i while planted legs lag behind",
  (side) => {
    const parts = lab.parts.filter((p) => p.anchor === "dummy");
    const chest = lab.parts[get("torso")];
    const hip = lab.parts[get("hip")];
    lab.blast(chest.position.clone().add(new Vector3(side, -1, 0)));
    step(6);
    for (const arm of parts.filter((p) => p.model === "forearm"))
      expect((arm.position.x - chest.position.x) * side).toBeLessThan(-0.12);
    const legs = parts.filter((p) => p.model === "shin");
    for (const leg of legs)
      expect((leg.position.x - hip.position.x) * side).toBeGreaterThan(0.04);
    expect(Math.abs(legs[0].position.x - legs[1].position.x)).toBeGreaterThan(
      0.005,
    );
  },
);

it("resists a torso hit more with planted boots and preserves total impulse", () => {
  function kick(anchor: "dummy" | "drop") {
    const parts = lab.parts.filter((p) => p.anchor === anchor);
    const chest = parts.find((p) => p.model === "torso")!;
    lab.strike(chest.data.physicsProp, chest.position, west, 12.1);
    const momentum = new Vector3();
    for (const { body } of parts)
      momentum.addScaledVector(body.linvel(), body.mass());
    expect(momentum.distanceTo(west.clone().multiplyScalar(12.1))).toBeLessThan(
      0.001,
    );
    return parts.find((p) => p.model === "shin")!.body.linvel().x;
  }
  expect(kick("dummy")).toBeGreaterThan(4 * kick("drop"));
});

it("spreads on a blast, shields the head on descent and settles after landing", () => {
  const parts = lab.parts.filter((p) => p.anchor === "dummy");
  const chest = lab.parts[get("torso")];
  const head = lab.parts[get("head")];
  const arms = parts.filter((p) => p.model === "forearm");
  lab.blast(chest.position.clone().add(new Vector3(1, -1, 0.2)));
  step(14);
  expect(chest.body.linvel().y).toBeGreaterThan(0);
  expect(arms[0].position.distanceTo(arms[1].position)).toBeGreaterThan(1);
  step(52);
  expect(chest.body.linvel().y).toBeLessThan(-3);
  for (const arm of arms)
    expect(arm.position.distanceTo(head.position)).toBeLessThan(0.55);
  step(360);
  expect(chest.position.y).toBeLessThan(0.55);
  expect(parts.every((p) => p.body.isSleeping())).toBe(true);
});

it("reaches to catch a face-down fall as the floor approaches, guarding with the other arm", () => {
  lab.release("dummy");
  const chest = lab.parts[get("torso")];
  const head = lab.parts[get("head")];
  const parts = lab.parts.filter((p) => p.anchor === "dummy");
  const prone = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    -Math.PI / 2,
  );
  for (const p of parts) {
    const offset = p.position
      .clone()
      .sub(chest.position)
      .applyQuaternion(prone);
    p.body.setTranslation(offset.add(new Vector3(-39, 4, -15)), true);
    p.body.setRotation(prone, true);
  }
  const arms = parts.filter((p) => p.model === "forearm");
  function reach(arm: typeof chest) {
    const hand = new Vector3(0, -0.15, 0)
      .applyQuaternion(arm.rotation)
      .add(arm.position);
    return chest.position.y - hand.y;
  }
  step(32);
  expect(Math.max(...arms.map(reach))).toBeLessThan(0.55);
  step(18);
  const [guard, lead] = arms.sort((a, b) => reach(a) - reach(b));
  expect(reach(lead)).toBeGreaterThan(0.62);
  expect(guard.position.distanceTo(head.position)).toBeLessThan(0.5);
  step(90);
  expect(parts.some((p) => p.hinge?.dislocated)).toBe(false);
});

it.each([
  ["arm", "forearm", -1],
  ["leg", "shin", 1],
] as const)(
  "only a hard reverse hit dislocates the %s hinge",
  (upper, lower, direction) => {
    const limb = lab.parts[get(lower)];
    const parent = lab.parts[get(upper)];
    const hit = new Vector3(direction, 0, 0);
    const end = limb.position.clone().add(new Vector3(0, -0.15, 0));
    lab.strike(limb.data.physicsProp, end, hit, 2);
    step(6);
    expect(limb.hinge?.dislocated).toBe(false);

    lab.resetLab();
    step(2);
    const id = get(lower);
    const struck = lab.parts[id];
    lab.strike(id, end, hit, 12.1);
    step(24);
    const bend = () => {
      const q = lab.parts[parent.data.physicsProp].rotation
        .clone()
        .invert()
        .multiply(struck.rotation);
      return direction * Math.sign(q.w) * 2 * Math.asin(q.z);
    };
    expect(bend()).toBeGreaterThan(0.35);
    expect(lab.parts.filter((p) => p.hinge?.dislocated)).toEqual([struck]);
    step(120);
    expect(bend()).toBeGreaterThan(0);
    lab.resetLab();
    expect(lab.parts[id].hinge?.dislocated).toBe(false);
  },
);

it("lets a fast swing overload an elbow without a direct hit or a net kick", () => {
  world.gravity = new Vector3();
  lab.release("dummy");
  const parts = lab.parts.filter((p) => p.anchor === "dummy");
  for (const p of parts)
    p.body.setTranslation(p.position.clone().add(new Vector3(0, 4, 0)), true);
  step(260);
  const upper = lab.parts[get("arm")];
  const lower = lab.parts[get("forearm")];
  const axis = new Vector3(0, 0, -1).applyQuaternion(upper.rotation);
  lower.body.applyTorqueImpulse(axis.multiplyScalar(2.5), true);
  step(12);
  expect(lower.hinge?.dislocated).toBe(true);
  const momentum = new Vector3();
  for (const { body } of parts)
    momentum.addScaledVector(body.linvel(), body.mass());
  expect(momentum.length()).toBeLessThan(0.01);
});

it("restores a dislocated elbow for a late joiner without replaying the snap", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  session = new PropSession(lab, shared, 1);
  const id = get("forearm");
  const arm = lab.parts[id];
  lab.strike(
    id,
    arm.position.clone().add(new Vector3(0, -0.14, 0)),
    west,
    12.1,
  );
  for (let i = 0; i < 90; i++) {
    session.before(arm.position);
    world.step();
    session.after(PHYSICS_STEP, true);
  }
  const replica = new RAPIER.World(world.gravity);
  const peer = new PropSession(new SummitProps(RAPIER, replica), shared, 2);
  try {
    const copy = peer.props.parts[id];
    expect(copy.hinge?.dislocated).toBe(true);
    expect(
      new Vector3().copy(copy.body.angvel()).distanceTo(arm.body.angvel()),
    ).toBeLessThan(0.001);
    replica.step();
    peer.after(PHYSICS_STEP, false);
    expect(copy.position.distanceTo(arm.position)).toBeLessThan(0.15);
  } finally {
    peer.dispose();
    replica.free();
    doc.destroy();
  }
});

it("can lift and throw the connected dummy by one forearm, then reset it", () => {
  const id = get("forearm");
  const grip = lab.parts[id];
  const target = grip.position.clone().add(new Vector3(0.5, 2, 0));
  for (let i = 0; i < 180; i++) {
    lab.pull(id, target);
    step(1);
  }
  expect(grip.position.distanceTo(target)).toBeLessThan(0.35);
  expect(lab.parts[get("torso")].position.y).toBeGreaterThan(2.5);
  lab.launch(id, west, 1);
  for (const p of lab.parts.filter((p) => p.anchor === "dummy")) {
    expect(p.body.linvel().x).toBeLessThan(-5);
    expect(p.body.linvel().x).toBeGreaterThan(-9);
  }
  lab.resetLab();
  step(3);
  expect(lab.parts[id].body.isFixed()).toBe(true);
  lab.strike(id, lab.parts[id].position, west, 11);
  step(6);
  const [struck, other] = lab.parts.filter(
    (p) => p.anchor === "dummy" && p.model === "forearm",
  );
  expect(struck.position.x).toBeLessThan(other.position.x - 0.15);
});
it("comes to rest with a drum and a crate afloat", () => {
  step(400);
  for (const p of lab.parts) {
    expect(p.previous).toEqual(p.position);
    expect(p.before).toEqual(p.rotation);
  }
  expect(lab.parts.filter((p) => p.wet).map((p) => p.model)).toEqual([
    "crate",
    "drum",
  ]);
  expect(
    lab.parts
      .filter((p) => p.wet)
      .every((p) => Math.abs(p.position.y - POOL.water) < 0.2),
  ).toBe(true);
  expect(
    lab.parts
      .filter((p) => p.body.isDynamic() && !p.body.isSleeping())
      .map((p) => p.model),
  ).toEqual([]);
});
it("batches distant drums and brings their detail back under optical zoom", () => {
  const display = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  onTestFinished(() => display.dispose());
  const near = display.group.getObjectByName("props:drum") as InstancedMesh;
  const far = display.group.getObjectByName(
    "props:drum:distant",
  ) as InstancedMesh;
  expect(far.material).toBe(near.material);
  expect(far.geometry.index!.count).toBeLessThan(
    near.geometry.index!.count / 4,
  );
  near.geometry.computeBoundingBox();
  far.geometry.computeBoundingBox();
  expect(far.geometry.boundingBox).toEqual(near.geometry.boundingBox);
  const drum = lab.parts.find((p) => p.model === "drum")!;
  const camera = new PerspectiveCamera(70, 1, 0.1, 200);
  const matrix = new Matrix4();
  function visibleIn(batch: InstancedMesh) {
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      if (
        new Vector3().setFromMatrixPosition(matrix).distanceTo(drum.position) <
        0.0001
      )
        return true;
    }
    return false;
  }
  function draw(distance: number, fov = 70) {
    camera.position.copy(drum.position).add(new Vector3(0, distance, 0.001));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.lookAt(drum.position);
    display.draw(lab, 1, -1, facilityView(camera));
    return [visibleIn(near), visibleIn(far)];
  }
  expect(draw(12)).toEqual([false, true]);
  expect(draw(9)).toEqual([false, true]);
  expect(draw(12, 20)).toEqual([true, false]);
  expect(draw(9)).toEqual([true, false]);
});

it("compacts instances as the camera turns without losing their poses or attached marks", () => {
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  onTestFinished(() => view.dispose());
  const drums = view.group.getObjectByName("props:drum") as InstancedMesh;
  const marks = view.group.getObjectByName("props:wrapped-holes") as Mesh;
  const chosen = lab.parts.filter((p) => p.model === "drum").at(-1)!;
  const id = chosen.data.physicsProp;
  lab.mark("test", new Vector3(0.3, 0, 0), new Vector3(1, 0, 0), id);
  const count = world.bodies.len();
  view.draw(lab, 1, -1);
  const all = drums.count;
  expect(marks.visible).toBe(true);
  expect(marks.geometry.drawRange.count).toBeGreaterThan(0);
  expect(view.group.getObjectByName("props:wrapped-breaks")!.visible).toBe(
    false,
  );
  expect(view.group.getObjectByName("props:stone-breaks")!.visible).toBe(false);
  const initial = marks.geometry.attributes.position.array.slice();
  const actual = new Matrix4();
  const camera = new PerspectiveCamera(20, 1, 0.1, 2600);
  camera.position.set(6, 1.83, -42);
  camera.lookAt(6, 2, -95);
  view.draw(lab, 1, -1, facilityView(camera));
  expect(drums.count).toBe(0);
  expect(drums.visible).toBe(false);
  camera.position.copy(chosen.position).add(new Vector3(2, 0, 0));
  camera.lookAt(chosen.position);
  view.draw(lab, 1, -1, facilityView(camera));
  expect(drums.visible).toBe(true);
  expect(drums.count).toBeLessThan(all);
  drums.getMatrixAt(drums.count - 1, actual);
  expect(
    new Vector3().setFromMatrixPosition(actual).distanceTo(chosen.position),
  ).toBeLessThan(0.0001);
  expect(marks.geometry.attributes.position.array).toEqual(initial);
  expect(world.bodies.len()).toBe(count);
});

it("wraps around the court lintel onto its underside without covering the light", () => {
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  onTestFinished(() => view.dispose());
  const hit = new Vector3(RACK_CENTERS[0], RACK_LINTEL + 0.039, COURT.entryZ);
  const fracture = 1.25;
  lab.mark("corner", hit, new Vector3(0, 0, 1), "obsidian", fracture);
  view.draw(lab, 1, -1);
  const wrapped = view.group.getObjectByName("props:wrapped-breaks") as Mesh;
  const bore = view.group.getObjectByName("props:wrapped-holes") as Mesh;
  expect(wrapped.visible && bore.visible).toBe(true);
  expect(wrapped.geometry).toBe(bore.geometry);
  expect(view.group.getObjectByName("props:stone-breaks")!.visible).toBe(false);
  expect(view.group.getObjectByName("props:bullet-holes")!.visible).toBe(false);
  const { position, normal, uv, boreUv } = wrapped.geometry.attributes;
  let front = false,
    bend = false,
    underside = false;
  for (let i = 0; i < wrapped.geometry.drawRange.count; i++) {
    const y = position.getY(i) - RACK_LINTEL,
      z = COURT.entryZ - position.getZ(i);
    expect(y).toBeGreaterThanOrEqual(-0.00001);
    expect(z).toBeGreaterThanOrEqual(-0.00001);
    expect(z).toBeLessThanOrEqual(0.11001);
    if (normal.getZ(i) > 0.999) front = true;
    if (normal.getZ(i) > 0.1 && normal.getY(i) < -0.1) bend = true;
    if (normal.getY(i) < -0.999 && z > 0.021) {
      underside = true;
      const radius = Math.hypot(uv.getX(i) - 0.5, uv.getY(i) - 0.5);
      expect(radius * fracture).toBeGreaterThan(0.12);
      expect(
        Math.hypot(boreUv.getX(i) - 0.5, boreUv.getY(i) - 0.5),
      ).toBeCloseTo((radius * fracture * breakSpan) / holeSpan, 5);
    }
  }
  expect({ front, bend, underside }).toEqual({
    front: true,
    bend: true,
    underside: true,
  });
  const initial = position.array.slice();
  view.draw(lab, 1, -1);
  expect(position.array).toEqual(initial);
  lab.marks.clear();
  view.draw(lab, 1, -1);
  expect(wrapped.visible || bore.visible).toBe(false);
});

it("carries a corner break with a moving block through translation and rotation", () => {
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  onTestFinished(() => view.dispose());
  const id = get("brick"),
    brick = lab.parts[id];
  lab.mark("corner", new Vector3(0.215, 0.18, 0), new Vector3(1, 0, 0), id);
  view.draw(lab, 1, -1);
  const wrapped = view.group.getObjectByName("props:wrapped-breaks") as Mesh;
  expect(wrapped.visible).toBe(true);
  const { position } = wrapped.geometry.attributes;
  const local = Array.from(
    { length: wrapped.geometry.drawRange.count },
    (_, i) =>
      new Vector3()
        .fromBufferAttribute(position, i)
        .sub(brick.position)
        .applyQuaternion(brick.rotation.clone().invert()),
  );
  expect(local.some((p) => p.y > 0.2124 && p.x < 0.19)).toBe(true);
  brick.position.set(3, 1, -19);
  brick.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  view.draw(lab, 1, -1);
  for (const [i, p] of local.entries()) {
    const actual = new Vector3().fromBufferAttribute(position, i);
    expect(
      actual.distanceTo(p.applyQuaternion(brick.rotation).add(brick.position)),
    ).toBeLessThan(0.00001);
  }
});

it("keeps bullet holes and broken stone aligned on walls and moving blocks until reset", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  session = new PropSession(lab, shared, 1);
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  onTestFinished(() => {
    view.dispose();
    range.attach(null, 1, "");
    doc.destroy();
  });
  const holes = view.group.getObjectByName(
    "props:bullet-holes",
  ) as InstancedMesh;
  const breaks = view.group.getObjectByName(
    "props:stone-breaks",
  ) as InstancedMesh;
  const cast = rangeCast(world, RAPIER);
  const cue = vi.fn();
  shared.listen(IMPACT_SCOPE, cue);
  function fire(time: number, eye: Vector3, direction: Vector3) {
    range.update(time, eye, "dragon");
    range.launch(
      "dragon",
      String(time),
      eye,
      eye.clone().addScaledVector(direction, 0.2),
      direction,
      cast,
    );
    range.advanceBullets(time + 0.1, cast);
  }
  function mark(index: number, fracture = 1.25) {
    const matrix = new Matrix4();
    holes.getMatrixAt(index, matrix);
    const surface = new Matrix4();
    breaks.getMatrixAt(index, surface);
    // Only the fracture scales with the weapon. The bore stays centred.
    const expected = matrix.clone().scale(new Vector3().setScalar(fracture));
    surface.elements.forEach((value, i) =>
      expect(value).toBeCloseTo(expected.elements[i], 5),
    );
    expect(holes.geometry.attributes.recess.getX(index)).toBeGreaterThan(0.01);
    return matrix;
  }
  const pos = (m: Matrix4) => new Vector3().setFromMatrixPosition(m);
  const normal = (m: Matrix4) => new Vector3(0, 0, 1).transformDirection(m);
  fire(1, new Vector3(-21, 3, -33), new Vector3(-0.25, 0.06, -1).normalize());
  fire(2, new Vector3(6, 2, -37), new Vector3(0, -1, 0));
  const wall = cue.mock.calls[0][0];
  expect(wall.surface).toBe("concrete");
  shared.receive(IMPACT_SCOPE, wall);
  shared.receive(IMPACT_SCOPE, { ...wall, id: "melee", kind: "melee" });
  view.draw(lab, 1, -1);
  expect(holes.count).toBe(2);
  expect(pos(mark(0)).z).toBeCloseTo(LAB.z - LAB.halfWidth + 0.2);
  expect(normal(mark(0)).z).toBeCloseTo(1);
  expect(pos(mark(1)).y).toBeCloseTo(0);
  expect(normal(mark(1)).y).toBeCloseTo(1);
  const floor = mark(1);
  const version = holes.instanceMatrix.version;
  const stoneVersion = breaks.instanceMatrix.version;
  view.draw(lab, 1, -1);
  expect(holes.instanceMatrix.version).toBe(version);
  expect(breaks.instanceMatrix.version).toBe(stoneVersion);
  const brick = lab.parts[get("brick")];
  fire(3, brick.position.clone().add(new Vector3(1, 0, 0)), west);
  view.draw(lab, 1, -1);
  expect(holes.count).toBe(3);
  expect(normal(mark(2)).x).toBeCloseTo(1);
  const local = pos(mark(2))
    .sub(brick.position)
    .applyQuaternion(brick.rotation.clone().invert());
  expect(local.x).toBeCloseTo(0.215);
  brick.body.setTranslation(new Vector3(-8, 2, -21), true);
  brick.body.setRotation(
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
    true,
  );
  step(1);
  view.draw(lab, 1, -1);
  expect(
    pos(mark(2)).distanceTo(
      local.applyQuaternion(brick.rotation).add(brick.position),
    ),
  ).toBeLessThan(0.00001);
  expect(normal(mark(2)).z).toBeCloseTo(-1);
  lab.resetLab();
  view.draw(lab, 1, -1);
  expect(holes.count).toBe(1);
  expect(breaks.count).toBe(1);
  expect(mark(0)).toEqual(floor);
  // The sloped catch fins sit in front of the flat backstop collider.
  fire(4, new Vector3(RANGE.x, 1.8, RANGE.back + 3), new Vector3(0, 0, -1));
  view.draw(lab, 1, -1);
  expect(holes.count).toBe(2);
  expect(pos(mark(1)).z).toBeGreaterThan(RANGE.back + 0.85);
  expect(normal(mark(1)).y).toBeLessThan(-0.3);
  const fin = cue.mock.calls.at(-1)![0];
  expect(fin.surface).toBe("obsidian");
  expect(breaks.count).toBe(2);
  expect(breaks.geometry.attributes.stonePatch.getY(0)).toBe(0);
  expect(breaks.geometry.attributes.stonePatch.getY(1)).toBe(1);
  expect(holes.instanceColor!.getX(0)).toBe(1);
  expect(holes.instanceColor!.getX(1)).toBeLessThan(0.25);
  expect(new Vector3(...fin.to).distanceTo(pos(mark(1)))).toBeLessThan(0.001);
  expect(new Vector3(...fin.normal).dot(normal(mark(1)))).toBeCloseTo(1);
  shared.receive(IMPACT_SCOPE, { ...fin, id: "pistol-fin", weapon: "falcon9" });
  view.draw(lab, 1, -1);
  expect(pos(mark(2, 0.75))).toEqual(pos(mark(1)));
});

it("recycles the oldest surface mark without changing any surviving decal", () => {
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  onTestFinished(() => view.dispose());
  const holes = view.group.getObjectByName(
    "props:bullet-holes",
  ) as InstancedMesh;
  const breaks = view.group.getObjectByName(
    "props:stone-breaks",
  ) as InstancedMesh;
  const mark = (i: number) =>
    lab.mark(String(i), new Vector3(6, 0, -45 - i * 0.1), new Vector3(0, 1, 0));
  for (let i = 0; i < lab.markLimit; i++) mark(i);
  view.draw(lab, 1, -1);
  const previous = holes.instanceMatrix.array.slice(16);
  const scales = Array.from({ length: holes.count }, (_, i) => {
    const m = new Matrix4();
    holes.getMatrixAt(i, m);
    return m.getMaxScaleOnAxis();
  });
  expect(Math.max(...scales) - Math.min(...scales)).toBeGreaterThan(0.25);
  const patch = breaks.geometry.attributes.stonePatch;
  const previousPatches = patch.array.slice(2);
  const varieties = Array.from({ length: breaks.count }, (_, i) =>
    patch.getX(i),
  );
  expect(new Set(varieties).size).toBe(4);
  mark(lab.markLimit);
  view.draw(lab, 1, -1);
  expect(lab.marks.has("0")).toBe(false);
  expect(holes.count).toBe(lab.markLimit);
  expect(holes.instanceMatrix.array.slice(0, -16)).toEqual(previous);
  expect(patch.array.slice(0, -2)).toEqual(previousPatches);
  expect(breaks.instanceMatrix.array).toEqual(holes.instanceMatrix.array);
});

it("uses the first actual projectile contact, shares the collapse and ignores delayed hits after a reset", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  session = new PropSession(lab, shared, 1);
  const timber = get("timber");
  const shelf = get("shelf");
  const joints = world.impulseJoints.len();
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
  expect(lab.parts[timber].data.panels![0].damage).toBe(0);
  world.removeCollider(screen, true);
  step(1);
  range.update(2, eye, "dragon");
  range.launch("dragon", "clear", eye, muzzle, west, cast);
  expect(lab.parts[timber].data.panels![0].damage).toBe(0);
  range.advanceBullets(2.1, cast);
  const shot = cue.mock.calls[1][0];
  expect(shot.prop).toBe(timber);
  expect(shot.surface).toBe("plywood");
  expect(shot.face).toBe(0);
  expect(lab.parts[timber].data.panels![0].damage).toBe(2);
  expect(lab.parts[timber].broken).toBe(false);
  range.update(3, eye, "dragon");
  range.launch("dragon", "break", eye, muzzle, west, cast);
  range.advanceBullets(3.1, cast);
  expect(lab.parts[timber].broken).toBe(true);
  for (let i = 0; i < 90; i++) {
    session.before(eye);
    world.step();
    session.after(PHYSICS_STEP, true);
  }

  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const peer = new PropSession(new SummitProps(RAPIER, replica), shared, 2);
  try {
    expect(
      peer.props.parts[shelf].position.distanceTo(lab.parts[shelf].position),
    ).toBeLessThan(0.001);
    expect(lab.parts[shelf].position.y).toBeLessThan(1.3);
    expect(peer.props.parts[timber].broken).toBe(true);
    peer.resetLab();
    peer.before(eye);
    session.before(eye);
    shared.receive(IMPACT_SCOPE, shot);
    expect(lab.marks.size).toBe(0);
    expect(world.impulseJoints.len()).toBe(joints);
    for (const state of [lab, peer.props]) {
      expect(state.parts[timber].broken).toBe(false);
      expect(state.parts[timber].data.panels![0].damage).toBe(0);
    }
    range.explode(lab.parts[get("pendulum")].position.clone(), 4, undefined);
    expect(lab.parts[get("pendulum")].body.isDynamic()).toBe(true);
    expect(peer.props.parts[get("pendulum")].body.isDynamic()).toBe(true);
  } finally {
    peer.dispose();
    replica.free();
    range.attach(null, 1, "");
    doc.destroy();
  }
});
it.each(["single", "pair"] as const)(
  "holds the stacked crates, then drops the blast deck starting with the %s drum",
  (first) => {
    const doc = new Y.Doc();
    const shared = new SharedWorld(doc);
    session = new PropSession(lab, shared, 1);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    onTestFinished(() => {
      range.attach(null, 1, "");
      doc.destroy();
    });
    const { x, z } = BLAST_BAY;
    const eye = new Vector3(x + 7.5, 1.83, z - 0.5);
    const cast = rangeCast(world, RAPIER);
    const joints = world.impulseJoints.len();
    const panels = lab.parts.filter((p) => p.model === "panel");
    const crates = lab.parts.filter(
      (p) =>
        p.model === "crate" &&
        Math.abs(p.position.x - x) < 1 &&
        p.position.y > 2,
    );
    const drums = lab.parts.filter((p) => p.model === "explosive");
    const load = [...panels, ...crates];
    expect(panels).toHaveLength(18);
    expect(crates).toHaveLength(14);
    step(360);
    expect(load.every((p) => p.position.y > 2.5 && p.body.isSleeping())).toBe(
      true,
    );

    function shoot(which: "single" | "pair", time: number) {
      const aim = new Vector3(...BLAST_BAY[which]).sub(eye).normalize();
      range.update(time, eye, "falcon9");
      range.launch(
        "falcon9",
        which,
        eye,
        eye.clone().addScaledVector(aim, 0.35),
        aim,
        cast,
      );
      range.advanceBullets(time + 0.1, cast);
    }
    shoot(first, 1);
    expect(drums.filter((p) => p.broken)).toHaveLength(
      first === "single" ? 1 : 2,
    );
    expect(lab.parts.some((p) => p.model === "post" && p.broken)).toBe(true);
    expect(world.impulseJoints.len()).toBeLessThan(joints);
    step(90);
    expect(panels.some((p) => p.position.y < 1.5)).toBe(true);
    expect(panels.some((p) => p.position.y > 2.5)).toBe(true);
    shoot(first === "single" ? "pair" : "single", 3);
    expect(drums.every((p) => p.broken)).toBe(true);
    step(240);
    expect(
      crates.filter((p) => p.position.y < 2).length,
    ).toBeGreaterThanOrEqual(12);

    session.resetLab();
    session.before(eye);
    expect(world.impulseJoints.len()).toBe(joints);
    for (const p of load) {
      const rebuilt = lab.parts[p.data.physicsProp];
      expect(rebuilt.model).toBe(p.model);
      expect(rebuilt.position.y).toBeGreaterThan(2.5);
    }
  },
);

it("breaks individual deck panels from below without igniting the drums", () => {
  const deck = lab.parts.filter((p) => p.model === "panel");
  const center = deck.filter((p) => Math.abs(p.position.z - BLAST_BAY.z) < 1.5);
  const crates = lab.parts.filter(
    (p) =>
      p.model === "crate" &&
      Math.abs(p.position.x - BLAST_BAY.x) < 1 &&
      Math.abs(p.position.z - BLAST_BAY.z) < 1.5,
  );
  const cast = rangeCast(world, RAPIER);
  const up = new Vector3(0, 1, 0);
  step(360);
  for (const p of center) {
    const from = p.position.clone().addScaledVector(up, -1);
    const hit: Contact = {};
    cast(from, up, 2, hit);
    expect(hit).toMatchObject({
      prop: p.data.physicsProp,
      face: 0,
      surface: "plywood",
    });
    lab.damagePanel(
      hit.prop!,
      0,
      "cut",
      new Vector3(-0.02, 0, 0),
      new Vector3(1, 0, 0),
      sheetHealth,
      6,
    );
    expect(p.broken).toBe(true);
  }
  step(120);
  expect(crates.some((p) => p.position.y < 1)).toBe(true);
  expect(deck.filter((p) => !p.broken)).toHaveLength(12);
  expect(lab.parts.every((p) => p.model !== "explosive" || !p.broken)).toBe(
    true,
  );
});

it("blasts exposed plywood and tumbles the surviving shell on a confirmed bullet hit", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  session = new PropSession(lab, shared, 1);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  const view = createDisplay(lab, {
    uniforms: {},
    floor: null,
  } as unknown as RoomProbe);
  const bang = vi.fn(view.blasts.ignite.bind(view.blasts));
  lab.onExplosion = bang;
  const [single, ...others] = lab.parts.filter((p) => p.model === "explosive");
  const crate = lab.parts.find(
    (p) => p.model === "crate" && p.position.distanceTo(single.position) < 1,
  )!;
  const drum = lab.parts.find(
    (p) => p.model === "drum" && p.position.distanceTo(single.position) < 3,
  )!;
  const id = single.data.physicsProp;
  const cast = rangeCast(world, RAPIER);
  const eye = single.position.clone().addScaledVector(west, -5);
  const cue = vi.fn();
  const stop = shared.listen(IMPACT_SCOPE, cue);
  const count = world.bodies.len();
  try {
    view.draw(lab, 1, -1);
    const mesh = view.group.getObjectByName("props:explosive") as InstancedMesh;
    expect(mesh.count).toBe(3);
    const aim: Contact = {};
    cast(eye, west, 6, aim);
    expect(aim).toMatchObject({ prop: id, surface: "steel" });
    range.update(1, eye, "falcon9");
    range.launch(
      "falcon9",
      "single",
      eye,
      eye.clone().addScaledVector(west, 0.35),
      west,
      cast,
    );
    expect(single.broken).toBe(false);
    range.advanceBullets(1.1, cast);
    shared.receive(IMPACT_SCOPE, cue.mock.calls[0][0]);
    expect(bang).toHaveBeenCalledOnce();
    expect(bang.mock.calls[0][0]).toMatchObject({
      id,
      origin: single.position,
    });
    expect(bang.mock.calls[0][0].vent.dot(west)).toBeCloseTo(-1);
    expect(single.body.isEnabled()).toBe(false);
    expect(lab.canCarry(id)).toBe(false);
    expect(lab.marks.size).toBe(0);
    expect(others.every((p) => !p.broken)).toBe(true);
    expect(drum.broken).toBe(false);
    expect(drum.body.linvel().y).toBeGreaterThan(0);
    expect(crate.data.panels![0].damage).toBeGreaterThanOrEqual(sheetHealth);
    expect(crate.data.panels![2].damage).toBe(0);
    expect(crate.body.linvel().z).toBeLessThan(-1);
    expect(Math.abs(crate.body.angvel().x)).toBeGreaterThan(1);
    step(1);
    view.draw(lab, 1, -1);
    view.update(PHYSICS_STEP);
    expect(view.blasts.visible).toBe(true);
    expect(mesh.count).toBe(2);
    expect(lab.wood.movingFragments).toBeGreaterThan(0);
    session.resetLab();
    session.before(eye);
    shared.receive(IMPACT_SCOPE, cue.mock.calls[0][0]);
    view.update(PHYSICS_STEP);
    view.draw(lab, 1, -1);
    expect(view.blasts.visible).toBe(false);
    expect(mesh.count).toBe(3);
    expect(world.bodies.len()).toBe(count);
    expect(lab.parts[crate.data.physicsProp].body.numColliders()).toBe(6);
    expect(lab.canCarry(id)).toBe(true);
  } finally {
    view.dispose();
    stop();
    range.attach(null, 1, "");
    doc.destroy();
  }
});

it("uses a moved barrel's current position to break planks and release their fasteners", () => {
  const doc = new Y.Doc();
  onTestFinished(() => doc.destroy());
  const shared = new SharedWorld(doc);
  session = new PropSession(lab, shared, 1);
  const barrel = lab.parts[get("explosive")];
  const plank = lab.parts.filter((p) => p.model === "plank")[5];
  const joints = world.impulseJoints.len();
  const position = plank.position.clone().add(new Vector3(0.95, -0.79, 0));
  barrel.body.setTranslation(position, true);
  step(1);
  const hit = {
    id: "moved",
    prop: barrel.data.physicsProp,
    owner: 1,
    weapon: "falcon9",
    labEpoch: shared.epoch(LAB_SCOPE),
    from: position.clone().addScaledVector(west, -1).toArray(),
    to: position.clone().addScaledVector(west, -0.305).toArray(),
  };
  shared.receive(IMPACT_SCOPE, { ...hit, id: "forged" });
  expect(barrel.broken).toBe(false);
  shared.emit(IMPACT_SCOPE, { ...hit, kind: "melee" });
  expect(barrel.broken).toBe(false);
  shared.emit(IMPACT_SCOPE, hit);
  expect(plank.broken).toBe(true);
  expect(plank.board!.pins.size).toBe(0);
  expect(world.impulseJoints.len()).toBeLessThan(joints);
  expect(
    lab.parts
      .filter((p) => p.model === "crate")
      .every((p) => p.body.numColliders() === 6),
  ).toBe(true);
  step(2);
  session.resetLab();
  session.before(west);
  expect(world.impulseJoints.len()).toBe(joints);
});

it("chains the pair from a mine, clears grips and restores spent drums silently for late joiners", () => {
  const doc = new Y.Doc(),
    remote = new Y.Doc();
  const shared = new SharedWorld(doc);
  session = new PropSession(lab, shared, 1);
  const range = new RangeSession();
  range.attach(shared, 1, "Player");
  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const sync = new SharedWorld(remote);
  const peer = new PropSession(new SummitProps(RAPIER, replica), sync, 2);
  const bang = vi.fn();
  peer.props.onExplosion = bang;
  const spent = (state: SummitProps) =>
    state.parts.filter((p) => p.model === "explosive" && p.broken).length;
  const broken = (state: SummitProps) =>
    state.parts.flatMap(
      (p) => p.data.panels?.map((panel) => panel.damage) ?? [],
    );
  try {
    const rear = lab.parts.find(
      (p) => p.position.distanceTo(new Vector3(...BLAST_BAY.rear)) < 0.05,
    )!;
    const local = vi.fn();
    lab.onExplosion = local;
    peer.grab(rear.data.physicsProp);
    expect(peer.held).toBe(rear.data.physicsProp);
    range.explode(
      new Vector3(...BLAST_BAY.pair).add(new Vector3(1.5, 0, 0)),
      1,
      undefined,
    );
    expect(spent(lab)).toBe(2);
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
    expect(bang).toHaveBeenCalledTimes(2);
    expect(bang.mock.calls).toEqual(local.mock.calls);
    const [[first], [second]] = bang.mock.calls;
    expect(first.seed).not.toBe(second.seed);
    expect(second.vent).toEqual(
      second.origin.clone().sub(first.origin).normalize(),
    );
    expect(peer.held).toBe(-1);
    expect(spent(peer.props)).toBe(2);
    expect(broken(peer.props)).toEqual(broken(lab));
    expect(
      broken(lab).filter((n) => n >= sheetHealth).length,
    ).toBeGreaterThanOrEqual(5);
    const lateProps = new SummitProps(RAPIER, replica);
    lateProps.onExplosion = bang;
    const late = new PropSession(lateProps, sync, 3);
    expect(spent(lateProps)).toBe(2);
    expect(broken(lateProps)).toEqual(broken(lab));
    expect(lateProps.wood.group.children).toHaveLength(0);
    expect(bang).toHaveBeenCalledTimes(2);
    late.dispose();
    session.resetLab();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
    peer.before(west);
    expect(spent(peer.props)).toBe(0);
    expect(broken(peer.props).every((n) => n === 0)).toBe(true);
  } finally {
    peer.dispose();
    replica.free();
    range.attach(null, 1, "");
    doc.destroy();
    remote.destroy();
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
  const id = lab.pick(new Vector3(-12, 1.15, -26.1), west)!.id;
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

it.each([-1, 1])(
  "swings a plank on the remaining pin after shooting the %i fixing, then releases it",
  (sign) => {
    const doc = new Y.Doc();
    const shared = new SharedWorld(doc);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    session = new PropSession(lab, shared, 1);
    const view = createDisplay(lab, {
      uniforms: {},
      floor: null,
    } as unknown as RoomProbe);
    onTestFinished(() => {
      view.dispose();
      range.attach(null, 1, "");
      doc.destroy();
    });
    const bolts = view.group.getObjectByName("props:bolts") as InstancedMesh;
    const p = lab.parts.filter((p) => p.model === "plank")[5];
    const id = p.data.physicsProp;
    const home = p.position.clone();
    const cast = rangeCast(world, RAPIER);
    const fire = (i: number, y: number) => {
      const eye = new Vector3(1, y, 0)
        .applyQuaternion(p.rotation)
        .add(p.position);
      const dir = west.clone().applyQuaternion(p.rotation);
      range.update(i, eye, "falcon9");
      range.launch(
        "falcon9",
        "pin" + i,
        eye,
        eye.clone().addScaledVector(dir, 0.2),
        dir,
        cast,
      );
      range.advanceBullets(i + 0.1, cast);
      view.draw(lab, 1, -1);
    };
    step(240);
    expect(p.position.distanceTo(home)).toBeLessThan(0.02);
    expect(p.board!.pins.size).toBe(2);
    view.draw(lab, 1, -1);
    const count = bolts.count;
    // Two walls, the load test, the barrel stop and three blast bay spans.
    expect(count).toBe(2 * 26 + 12 + 1 + 3 * 12);
    fire(1, sign * 0.84);
    expect(p.board!.pins.size).toBe(1);
    expect(bolts.count).toBe(count - 1);
    expect(lab.canCarry(id)).toBe(false);
    step(18);
    const pin = new Vector3(-0.018, -sign * 0.84, 0);
    const anchor = pin.clone().applyQuaternion(p.rotation).add(p.position);
    const free = new Vector3(0, sign * 0.84, 0)
      .applyQuaternion(p.rotation)
      .add(p.position);
    expect(anchor.distanceTo(pin.add(home))).toBeLessThan(0.035);
    expect(Math.abs(free.x - home.x)).toBeGreaterThan(0.04);
    fire(2, -sign * 0.84);
    expect(p.board!.pins.size).toBe(0);
    expect(bolts.count).toBe(count - 2);
    expect(lab.canCarry(id)).toBe(true);
    step(150);
    expect(p.position.y).toBeLessThan(1);
    session.resetLab();
    session.before(home);
    view.draw(lab, 1, -1);
    expect(bolts.count).toBe(count);
    expect(lab.canCarry(id)).toBe(false);
  },
);

it("splinters individual boards, drops the rest when both rails fail and recreates the wall on reset", () => {
  const planks = lab.parts.filter((p) => p.model === "plank").slice(0, 11);
  const rails = lab.parts.filter((p) => p.model === "rail").slice(0, 2);
  const initial = world.impulseJoints.len();
  const shoot = (p: (typeof planks)[number], shot: string) =>
    lab.damagePanel(
      p.data.physicsProp,
      0,
      shot,
      new Vector3(p.board!.sheet.depth / 2, 0, 0),
      west,
      2,
      12,
    );
  const p = planks[5];
  shoot(p, "dent");
  expect(p.broken).toBe(false);
  shoot(p, "tear");
  expect(p.broken).toBe(true);
  expect(p.body.numColliders()).toBe(0);
  expect(looseBoards().length).toBeGreaterThan(2);
  expect(world.impulseJoints.len()).toBe(initial - 2);
  step(2);
  const from = p.position.clone().add(new Vector3(0.8, 0, 0));
  expect(rangeCast(world, RAPIER)(from, west, 1.1)).toBeUndefined();
  const other = planks[2];
  for (const [i, rail] of rails.entries()) {
    shoot(rail, "r" + i);
    shoot(rail, "s" + i);
    expect(rail.broken).toBe(true);
    expect(other.board!.pins.size).toBe(1 - i);
  }
  expect(world.impulseJoints.len()).toBe(initial - 26);
  step(320);
  expect(looseBoards()).toHaveLength(0);
  expect(other.position.y).toBeLessThan(1);
  lab.resetLab();
  expect(world.impulseJoints.len()).toBe(initial);
  expect(lab.parts[p.data.physicsProp].broken).toBe(false);
});

it("restores missing bolts for a late arrival and shares wall destruction and reset", () => {
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  session = new PropSession(lab, shared, 1);
  const id = get("plank");
  const p = lab.parts[id];
  const shoot = (shot: string, y: number) => {
    const hit = new Vector3(0.018, y, 0)
      .applyQuaternion(p.rotation)
      .add(p.position);
    shared.emit(IMPACT_SCOPE, {
      id: shot,
      weapon: "dragon",
      labEpoch: shared.epoch(LAB_SCOPE),
      owner: 1,
      prop: id,
      face: 0,
      to: hit.toArray(),
      from: hit
        .clone()
        .add(new Vector3(1, 0, 0))
        .toArray(),
    });
  };
  shoot("bolt", 0.84);
  const replica = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const peer = new PropSession(new SummitProps(RAPIER, replica), shared, 2);
  try {
    const other = peer.props.parts[id];
    expect(other.board!.pins.size).toBe(1);
    expect(other.data.panels![0].damage).toBe(2);
    shoot("split", 0);
    expect(p.broken).toBe(true);
    expect(other.broken).toBe(true);
    expect(other.board!.pins.size).toBe(0);
    session.resetLab();
    for (const state of [session, peer]) {
      state.before(new Vector3());
      const fresh = state.props.parts[id];
      expect(fresh.broken).toBe(false);
      expect(fresh.board!.pins.size).toBe(2);
      expect(fresh.data.panels![0].damage).toBe(0);
    }
  } finally {
    peer.dispose();
    replica.free();
    doc.destroy();
  }
});

it("keeps the drum's rolled hoops and recessed lids inside its physics cylinder", () => {
  const geometry = propGeometry("drum");
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new Vector3());
  expect(size.x).toBeCloseTo(0.61, 5);
  expect(size.y).toBeCloseTo(0.91, 5);
  expect(size.z).toBeCloseTo(0.61, 5);
  const mesh = new InstancedMesh(geometry, undefined, 1);
  const side = (y: number) =>
    new Raycaster(new Vector3(1, y, 0), west).intersectObject(mesh)[0].point.x;
  expect(side(0.18)).toBeGreaterThan(side(0) + 0.01);
  const lid = new Raycaster(new Vector3(0.06, 1, 0), new Vector3(0, -1, 0));
  expect(lid.intersectObject(mesh)[0].point.y).toBeCloseTo(0.43, 4);
  mesh.dispose();
  geometry.dispose();
});

it("leaves two metres open above the peg mounts under the loaded ramp and suspended dummies", () => {
  const top =
    PEGS.bottom +
    (PEGS.rows - 1) * PEGS.rise +
    PEGS.plateOffset +
    PEGS.plateHeight / 2;
  const gap = new RAPIER.Cuboid(
    PEGS.length / 2 - 0.001,
    1,
    (PEGS.columns * PEGS.pitch) / 2,
  );
  expect(
    world.intersectionWithShape(
      new Vector3(PEGS.wall + PEGS.length / 2, top + 1, LAB.z),
      new Quaternion(),
      gap,
    ),
  ).toBeNull();
});

it.each(["stopper", "decking"] as const)(
  "shooting the %s from the floor releases the sleeping barrels through the pegs",
  (model) => {
    const doc = new Y.Doc();
    const shared = new SharedWorld(doc);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    session = new PropSession(lab, shared, 1);
    onTestFinished(() => {
      range.attach(null, 1, "");
      doc.destroy();
    });
    const drums = lab.parts.filter(
      (p) => p.model === "drum" && p.position.y > BARREL_RAMP.height,
    );
    const home = drums.map((p) => p.position.clone());
    const stop = lab.parts[get("stopper")];
    const target = lab.parts[get(model)];
    const joints = world.impulseJoints.len();
    expect(drums).toHaveLength(BARREL_RAMP.barrels);
    step(450);
    expect(drums.every((p) => p.body.isSleeping())).toBe(true);
    const eye = new Vector3(-43, 1.75, LAB.z);
    const dir = target.position.clone().sub(eye).normalize();
    const cast = rangeCast(world, RAPIER);
    function shoot(i: number) {
      range.update(i, eye, "dragon");
      range.launch(
        "dragon",
        "release" + i,
        eye,
        eye.clone().addScaledVector(dir, 0.2),
        dir,
        cast,
      );
      range.advanceBullets(i + 0.2, cast);
      step(9);
    }
    shoot(1);
    expect(target.broken).toBe(false);
    expect(stop.board!.pins.size).toBe(1);
    shoot(2);
    expect(target.broken).toBe(true);
    expect(stop.board!.pins.size).toBe(0);
    const contacts = drums.map(() => new Set<number>());
    for (let t = 0; t < 12 / PHYSICS_STEP; t++) {
      step(1);
      drums.forEach((p, j) =>
        world.contactPairsWith(p.body.collider(0), (c) => {
          if (c.shapeType() === RAPIER.ShapeType.TriMesh)
            contacts[j].add(
              Math.round((p.position.y - PEGS.bottom) / PEGS.rise),
            );
        }),
      );
    }
    expect(contacts.every((rows) => rows.size >= 3)).toBe(true);
    expect(drums.every((p) => p.position.y < 1)).toBe(true);
    expect(
      lab.parts
        .filter((p) => p.anchor?.startsWith("drop"))
        .every((p) => p.body.isFixed()),
    ).toBe(true);
    session.resetLab();
    session.before(eye);
    step(3);
    expect(world.impulseJoints.len()).toBe(joints);
    expect(lab.parts[get("stopper")].board!.pins.size).toBe(1);
    drums.forEach((p, i) =>
      expect(
        lab.parts[p.data.physicsProp].position.distanceTo(home[i]),
      ).toBeLessThan(0.04),
    );
  },
);

it("lets the uphill drums fall through a missing middle section while the stop holds the rest", () => {
  step(450);
  const drums = lab.parts.filter(
    (p) => p.model === "drum" && p.position.y > BARREL_RAMP.height,
  );
  const id = get("decking") + Math.floor(BARREL_RAMP.sections / 2);
  lab.damagePanel(id, 0, "gap", new Vector3(), west, sheetHealth, 0, false);
  step(240);
  expect(drums[0].position.y).toBeGreaterThan(BARREL_RAMP.height);
  expect(drums.at(-1)!.position.y).toBeLessThan(BARREL_RAMP.height - 1);
  expect(lab.parts[get("stopper")].board!.pins.size).toBe(1);
});

it.each(DROP_SLOTS)(
  "releases $anchor through successive peg rows without disturbing the other dummies",
  ({ anchor }) => {
    const doc = new Y.Doc();
    const shared = new SharedWorld(doc);
    const range = new RangeSession();
    range.attach(shared, 1, "Player");
    session = new PropSession(lab, shared, 1);
    onTestFinished(() => {
      range.attach(null, 1, "");
      doc.destroy();
    });
    const dummy = lab.parts.filter((p) => p.anchor === anchor);
    const target = dummy.find((p) => p.model === "torso")!;
    const start = target.position.clone();
    const eye = new Vector3(-46, 1.75, LAB.z);
    const direction = start.clone().sub(eye).normalize();
    const cast = rangeCast(world, RAPIER);
    range.update(1, eye, "dragon");
    range.launch(
      "dragon",
      "release",
      eye,
      eye.clone().addScaledVector(direction, 0.2),
      direction,
      cast,
    );
    range.advanceBullets(1.2, cast);
    expect(dummy.every((p) => p.body.isDynamic())).toBe(true);
    const contacts = new Set<number>();
    for (let i = 0; i < 8 / PHYSICS_STEP; i++) {
      step(1);
      for (const p of dummy)
        world.contactPairsWith(p.body.collider(0), (c) => {
          if (c.shapeType() === RAPIER.ShapeType.TriMesh)
            contacts.add(Math.round((p.position.y - PEGS.bottom) / PEGS.rise));
        });
    }
    expect(contacts.has(PEGS.rows - 1)).toBe(true);
    expect(contacts.size).toBeGreaterThanOrEqual(3);
    expect(target.position.y).toBeLessThan(1);
    expect(lab.parts[get("torso")].body.isFixed()).toBe(true);
    for (const other of DROP_SLOTS) {
      if (other.anchor === anchor) continue;
      const rig = lab.rigs.get(other.anchor)!;
      expect(rig.parts.every((p) => p.body.isFixed())).toBe(true);
    }
    session.resetLab();
    session.before(eye);
    const restored = lab.parts[target.data.physicsProp];
    expect(restored.body.isFixed()).toBe(true);
    expect(restored.position).toEqual(start);
  },
);
