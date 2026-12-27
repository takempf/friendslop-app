// @vitest-environment happy-dom
import { RANGE, TARGET_RADIUS, TARGETS, WAVE_SIZE } from "@/constants/range";
import { CuboidCollider, RigidBody, useRapier } from "@react-three/rapier";
import { extend } from "@react-three/fiber";
import { useEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BatchedMesh,
  CanvasTexture,
  Matrix4,
  InstancedMesh,
  MeshStandardMaterial,
  Points,
  Vector3,
} from "three";
import { it, expect, vi, onTestFinished } from "vitest";
import * as Y from "yjs";
import { SharedWorld } from "@/engine/networking/SharedWorld";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { REPAIR_SECONDS } from "@/world/summit/plates";
import { Targets } from "./Targets";
import { RangeHUD } from "@/games/firingRange/RangeHUD";
import {
  FiringRangeProvider,
  useRangeSession,
} from "@/games/firingRange/FiringRangeProvider";
import type { RangeSession } from "@/games/firingRange/RangeSession";
import { shotImpulse, WEAPONS } from "@/gameplay/equipment/weapons";

const sound = vi.hoisted(() => vi.fn());
vi.mock("@/engine/audio/AudioManager", () => ({
  audioManager: { playCeramicSound: sound },
}));
vi.mock("@/world/summit/materials/markings", () => ({
  targetInk: () => new CanvasTexture(document.createElement("canvas")),
}));
extend({ InstancedMesh, MeshStandardMaterial });

async function setup() {
  const ui = document.createElement("div");
  ui.innerHTML = renderToStaticMarkup(<RangeHUD />);
  document.body.append(ui);
  onTestFinished(() => ui.remove());
  const health = ui.querySelector<HTMLElement>("#range-health")!;
  const bars = health.querySelectorAll<HTMLElement>('[role="meter"]');
  let physics!: ReturnType<typeof useRapier>;
  const doc = new Y.Doc();
  const shared = new SharedWorld(doc);
  const eye = new Vector3(TARGETS[0].x, 1.8, RANGE.firingLine + 1.4),
    downrange = new Vector3(0, 0, -1);
  let range!: RangeSession;
  function Fixture() {
    physics = useRapier();
    const session = useRangeSession();
    useEffect(() => {
      range = session;
      session.attach(shared, 1, "Tester");
      session.setConnected([1]);
      return () => session.attach(null, 1, "Tester");
    }, [session]);
    return (
      <>
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider
            args={[RANGE.halfWidth, 0.25, (RANGE.entrance - RANGE.back) / 2]}
            position={[RANGE.x, -0.25, (RANGE.entrance + RANGE.back) / 2]}
            restitution={0.5}
          />
          {/* Edge targets can send chips beyond the deck without the side walls. */}
          {[-1, 1].map((side) => (
            <CuboidCollider
              key={side}
              args={[
                RANGE.wallInset,
                RANGE.ceiling / 2,
                (RANGE.entrance - RANGE.back) / 2,
              ]}
              position={[
                RANGE.x + side * RANGE.halfWidth,
                RANGE.ceiling / 2,
                (RANGE.entrance + RANGE.back) / 2,
              ]}
            />
          ))}
        </RigidBody>
        <Targets />
      </>
    );
  }
  const mount = await createPhysicsScene();
  const { scene, advance, camera } = await mount(
    <FiringRangeProvider>
      <Fixture />
    </FiringRangeProvider>,
  );
  camera.position.copy(eye);
  onTestFinished(() => {
    range.attach(null, 1, "Tester");
    doc.destroy();
    sound.mockClear();
  });
  return {
    range,
    scene,
    advance,
    physics,
    eye,
    downrange,
    camera,
    health,
    bars,
  };
}

it("spans each target height with one thin, smooth rod", async () => {
  const { scene, advance } = await setup();
  advance(0);
  const rods = scene.getObjectByName("range:rods") as InstancedMesh;
  const { position, normal } = rods.geometry.attributes;
  expect(rods.geometry.index!.count / 3).toBeLessThanOrEqual(16);
  for (let i = 0; i < position.count; i++) {
    const radial = new Vector3(position.getX(i), 0, position.getZ(i));
    expect(radial.length()).toBeLessThan(0.015);
    expect(
      radial.normalize().dot(new Vector3().fromBufferAttribute(normal, i)),
    ).toBeCloseTo(1, 5);
  }

  const matrix = new Matrix4();
  expect(rods.count).toBe(TARGETS.length);
  for (const [i, target] of TARGETS.entries()) {
    rods.getMatrixAt(i, matrix);
    const top = new Vector3(0, 0.5, 0).applyMatrix4(matrix);
    const bottom = new Vector3(0, -0.5, 0).applyMatrix4(matrix);
    expect(top.y).toBeCloseTo(RANGE.railHeight - 0.16);
    expect(bottom.x).toBeCloseTo(target.x);
    expect(bottom.y).toBeCloseTo(target.y + 0.91);
    expect(bottom.z).toBeCloseTo(target.z);
  }
});

it("renders debris once per break, keeps the carrier, and restores the face after practice and a trial", async () => {
  const { range, scene, advance, eye, downrange, camera, bars } = await setup();
  const face = scene.getObjectByName("range:targets") as InstancedMesh;
  expect(scene.getObjectByName("range:meters")).toBeUndefined();
  expect(bars).toHaveLength(TARGETS.length);
  const bar = bars[0];
  const fill = bar.querySelector("span")!;
  const clamps = scene.getObjectByName("range:clamps") as InstancedMesh;
  const debris = scene.getObjectByName("range:chips")!;
  const dust = debris.children.find((o) => o instanceof Points)!;
  const matrix = new Matrix4();
  face.geometry.computeBoundingBox();
  const size = face.geometry.boundingBox!.getSize(new Vector3());
  expect(size.x).toBeCloseTo(TARGET_RADIUS * 2, 5);
  expect(size.y).toBeCloseTo(size.x, 5);
  expect(size.z).toBeCloseTo(0.05, 5);
  let now = 100;
  const clock = vi
    .spyOn(performance, "now")
    .mockImplementation(() => now * 1000 - performance.timeOrigin);
  onTestFinished(() => {
    clock.mockRestore();
  });
  advance(0);
  expect(face.count).toBe(TARGETS.length);
  expect(bar.hidden).toBe(false);
  expect(bar.getAttribute("aria-valuenow")).toBe("4");
  const version = face.instanceMatrix.version;
  advance(0.01);
  expect(face.instanceMatrix.version).toBe(version);
  const white = eye.clone().add(new Vector3(0.5, 0, 0));
  for (let i = 1; i <= 4; i++) {
    range.shoot(white, downrange, 100, now, "falcon9");
    advance(0.01 + i * 0.005);
    if (i < 4) {
      expect(face.count).toBe(TARGETS.length);
      expect(sound).not.toHaveBeenCalled();
      expect(bar.hidden).toBe(false);
      expect(bar.getAttribute("aria-valuenow")).toBe(String(4 - i));
      expect(fill.style.transform).toBe(`scaleX(${1 - i / 4})`);
    }
  }
  advance(0.04);
  expect(face.count).toBe(TARGETS.length - 1);
  face.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeCloseTo(TARGETS[1].x);
  expect(clamps.count).toBe(TARGETS.length);
  expect(bar.hidden).toBe(true);
  expect(bar.getAttribute("aria-valuenow")).toBe("0");
  expect(fill.style.transform).toBe("scaleX(0)");
  const chips = debris.children.find((o) => o instanceof BatchedMesh)!;
  expect(chips.instanceCount).toBeGreaterThan(0);
  expect(dust.visible).toBe(true);
  expect(sound).toHaveBeenCalledOnce();
  now += REPAIR_SECONDS;
  advance(0.06);
  expect(face.count).toBe(TARGETS.length);
  expect(bar.hidden).toBe(false);
  expect(fill.style.transform).toBe("scaleX(1)");
  range.start("falcon9", 0, now, eye);
  advance(0.08);
  expect(face.count).toBe(0);
  expect([...bars].every((bar) => bar.hidden)).toBe(true);
  expect(sound).toHaveBeenCalledOnce();
  now += 3;
  advance(0.1);
  expect(face.count).toBe(WAVE_SIZE);
  expect(clamps.count).toBe(WAVE_SIZE);
  now += 0.3;
  range.shoot(eye, downrange, 100, now, "falcon9");
  advance(0.12);
  expect(sound).toHaveBeenCalledTimes(2);
  expect(face.count).toBe(WAVE_SIZE - 1);
  expect(bar.hidden).toBe(true);
  now += REPAIR_SECONDS;
  advance(0.2);
  expect(face.count).toBe(WAVE_SIZE - 1);
  for (let i = 1; i < WAVE_SIZE; i++) {
    const origin = range.target(i, now).point.add(new Vector3(0, 0, 1));
    range.shoot(origin, downrange, 2, now, "falcon9", String(i));
  }
  advance(0.21);
  expect(sound).toHaveBeenCalledTimes(6);
  expect(face.count).toBe(WAVE_SIZE);
  expect(bar.getAttribute("aria-label")).toBe("30 m target health");
  expect(bar.getAttribute("aria-valuenow")).toBe("4");
  now = range.mine!.end;
  range.update(now, eye, "falcon9");
  advance(0.22);
  expect(face.count).toBe(TARGETS.length);
  expect(bar.hidden).toBe(false);
  expect(fill.style.transform).toBe("scaleX(1)");
  expect(range.mine?.status).toBe("failed");

  // Long range faces turn in 3D. Their bars only translate in screen space.
  eye.x = TARGETS[2].x;
  camera.position.copy(eye);
  range.start("falcon9", 2, now, eye);
  now += 3.5;
  advance(0.24);
  const target = range.target(2, now);
  expect(target.angle).toBeGreaterThan(0);
  face.getMatrixAt(2, matrix);
  expect(
    new Vector3().setFromMatrixPosition(matrix).distanceTo(target.point),
  ).toBeLessThan(1e-5);
  expect(matrix.elements[8]).toBeCloseTo(Math.sin(target.angle));
  const anchor = target.point
    .clone()
    .add(new Vector3(0, 0.93, 0))
    .project(camera);
  expect(bars[2].style.transform).toBe(
    `translate3d(${(1 + anchor.x) * 400}px, ${(1 - anchor.y) * 300}px, 0)`,
  );
});

it("tracks a stationary face with the camera and hides bars behind cover or outside the view", async () => {
  const { advance, camera, health, bars, eye, physics } = await setup();
  advance(0);
  const bar = bars[0];
  const initial = bar.style.transform;
  expect(health.hidden).toBe(false);
  expect(bar.hidden).toBe(false);
  camera.position.x += 1;
  advance(0.02);
  expect(bar.style.transform).not.toBe(initial);
  camera.rotation.y = Math.PI;
  advance(0.04);
  expect(bar.hidden).toBe(true);
  camera.rotation.y = 0;
  const cover = physics.rapier.ColliderDesc.cuboid(2, 2, 0.5).setTranslation(
    eye.x,
    eye.y,
    eye.z - 3,
  );
  physics.world.createCollider(cover);
  advance(0.06);
  expect(bar.hidden).toBe(true);
  camera.position.z = RANGE.entrance + 3;
  advance(0.08);
  expect(health.hidden).toBe(true);
});

it("sprays ceramic dust at a non-breaking bullet strike without losing the target", async () => {
  const { range, scene, advance, eye, downrange } = await setup();
  let now = 104;
  const clock = vi
    .spyOn(performance, "now")
    .mockImplementation(() => now * 1000 - performance.timeOrigin);
  onTestFinished(() => clock.mockRestore());
  range.start("falcon9", 0, 100, eye);
  range.update(now, eye, "falcon9");
  advance(0);
  const muzzle = eye.clone().add(new Vector3(0.5, -0.12, -0.5));
  const clear = () => undefined;
  range.launch("falcon9", "test", eye, muzzle, downrange, clear);
  now += 0.1;
  range.advanceBullets(now, clear);
  advance(0.02);
  const group = scene.getObjectByName("range:chips")!;
  const dust = group.children.find((o) => o instanceof Points)!;
  const start = new Vector3().fromBufferAttribute(
    dust.geometry.attributes.position,
    0,
  );
  expect(start.distanceTo(muzzle.setZ(TARGETS[0].z))).toBeLessThan(0.08);
  expect(dust.visible).toBe(true);
  expect(range.target(0, now)).toMatchObject({ visible: true, damage: 1 });
  expect(group.children.some((o) => o instanceof BatchedMesh)).toBe(false);
});

it.each(["falcon9", "dragon"] as const)(
  "transfers the %s round's momentum and torque at an off-centre strike",
  async (weapon) => {
    const { range, advance, physics, eye } = await setup();
    const clear = () => undefined;
    const direction = new Vector3(0.6, 0, -0.8);
    const point = new Vector3()
      .copy(TARGETS[0])
      .add(new Vector3(0.32, 0.12, 0));
    // Equal flight times give both rounds the same drop and fracture pattern.
    const muzzle = point
      .clone()
      .addScaledVector(direction, -0.015 * WEAPONS[weapon].speed);
    const now = range.now();
    if (weapon === "dragon") range.start(weapon, 0, now - 4, eye);
    advance(0);
    for (let i = 4; i > 0; i--) {
      const time = now - i * 0.2;
      range.update(time, eye, weapon);
      range.launch(weapon, String(i), eye, muzzle, direction, clear);
      range.advanceBullets(time + 0.1, clear);
    }
    // Sample the launch before the first fixed step redistributes momentum.
    advance(0.001);
    let struck = 0;
    const momentum = new Vector3();
    physics.world.forEachRigidBody((body) => {
      if (!body.isDynamic()) return;
      const arm = point.clone().sub(body.translation());
      const velocity = new Vector3().copy(body.linvel());
      if (arm.length() > 0.14) {
        expect(velocity.dot(direction)).toBeLessThan(3);
        return;
      }
      struck++;
      momentum.addScaledVector(velocity, body.mass());
      const torque = arm.cross(direction).normalize();
      expect(torque.dot(body.angvel())).toBeGreaterThan(10);
    });
    expect(struck).toBe(3);
    // Allow for the radial scatter and the face shedding downrange.
    const expected = direction.multiplyScalar(shotImpulse(weapon));
    expect(Math.abs(momentum.x - expected.x)).toBeLessThan(1.5);
    expect(momentum.z).toBeLessThan(expected.z);
  },
);

it("keeps holes fixed to a moving target until it shatters", async () => {
  const { range, scene, advance, eye, downrange } = await setup();
  let now = 103;
  const clock = vi
    .spyOn(performance, "now")
    .mockImplementation(() => now * 1000 - performance.timeOrigin);
  onTestFinished(() => clock.mockRestore());
  eye.x = TARGETS[1].x;
  range.start("falcon9", 1, 100, eye);
  const holes = scene.getObjectByName("range:bullet-holes") as InstancedMesh;
  const faces = scene.getObjectByName("range:targets") as InstancedMesh;
  const clear = () => undefined;
  const localMark = () => {
    const pose = new Matrix4(),
      mark = new Matrix4();
    faces.getMatrixAt(1, pose);
    holes.getMatrixAt(0, mark);
    return pose.invert().multiply(mark);
  };
  function shoot(i: number) {
    range.update(now, eye, "falcon9");
    const muzzle = range
      .target(1, now)
      .point.add(new Vector3(0.09 * i, 0.46, 1));
    range.launch("falcon9", String(i), eye, muzzle, downrange, clear);
    now += 0.08;
    range.advanceBullets(now, clear);
    advance(i * 0.02);
  }
  advance(0);
  shoot(1);
  expect(holes.count).toBe(1);
  const first = localMark();
  expect(first.elements[12]).toBeCloseTo(0.09, 1);
  shoot(2);
  expect(holes.count).toBe(2);
  localMark().elements.forEach((v, i) =>
    expect(v).toBeCloseTo(first.elements[i], 5),
  );
  shoot(3);
  expect(holes.count).toBe(3);
  shoot(4);
  expect(holes.count).toBe(0);
  expect(range.target(1, now).visible).toBe(false);
});

it("keeps six rapid breaks full-size for five seconds each, with little rebound on the range deck", async () => {
  const { range, scene, advance, eye, downrange, physics } = await setup();
  let now = 200;
  const clock = vi
    .spyOn(performance, "now")
    .mockImplementation(() => now * 1000 - performance.timeOrigin);
  onTestFinished(() => clock.mockRestore());
  const group = scene.getObjectByName("range:chips")!;
  const bursts = () => group.children.filter((o) => o instanceof BatchedMesh);
  const dust = group.children.find((o) => o instanceof Points)!;
  const matrix = new Matrix4();
  const scale = new Vector3();
  const minimumHeight = new Map<number, number>();
  let rise = 0,
    lowest = 5;
  advance(0);
  const first: BatchedMesh[] = [];
  const clear = () => undefined;
  // Fire every eight fixed steps, then sample the deck until all bursts expire.
  for (let i = 1; i <= 341; i++) {
    now = 200 + i / 60;
    const index = (i - 1) / 8;
    if (Number.isInteger(index) && index < TARGETS.length) {
      const target = TARGETS[index];
      const start = new Vector3(
        target.x + (index % 2 ? -0.54 : 0.13),
        target.y + 0.12,
        eye.z,
      );
      range.update(now - 0.25, eye, "dragon");
      for (let shot = 0; shot < 4; shot++)
        range.launch("dragon", String(shot), eye, start, downrange, clear);
      range.advanceBullets(now, clear);
      expect(range.target(index, now).visible).toBe(false);
    }
    advance(i / 60);
    if (Number.isInteger(index) && index < TARGETS.length) {
      const burst = bursts()[index];
      expect(burst.instanceCount).toBeGreaterThan(5);
      first.push(burst);
    }
    if (i === 60 || i === 298) expect(bursts()).toEqual(first);
    if (i === 120) expect(dust.visible).toBe(false);
    physics.world.forEachRigidBody((body) => {
      if (!body.isDynamic()) return;
      const y = body.translation().y;
      lowest = Math.min(lowest, y);
      const min = Math.min(y, minimumHeight.get(body.handle) ?? Infinity);
      minimumHeight.set(body.handle, min);
      if (min < 0.35) rise = Math.max(rise, y - min);
    });
    if (i === 298) {
      let tallest = 0;
      for (const b of first) {
        expect(b.visible).toBe(true);
        for (let n = 0; n < b.instanceCount; n++) {
          b.getMatrixAt(n, matrix);
          tallest = Math.max(tallest, matrix.elements[13]);
          expect(scale.setFromMatrixScale(matrix).x).toBeCloseTo(1, 5);
        }
      }
      // The thicker shards can come to rest in small stacks.
      expect(tallest).toBeLessThan(0.15);
      // Sleeping piles remain on screen after their physics bodies retire.
      expect(physics.world.bodies.len()).toBe(1);
    }
    if (i === 302) expect(bursts()).toEqual(first.slice(1));
  }
  expect(rise).toBeLessThan(0.08);
  expect(lowest).toBeGreaterThan(0);
  expect(bursts()).toHaveLength(0);
  expect(physics.world.bodies.len()).toBe(1);
});
