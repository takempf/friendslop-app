import RAPIER from "@dimforge/rapier3d-compat";
import {
  Box3,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Vector3,
} from "three";
import { assert, expect, it, onTestFinished } from "vitest";
import { drahov } from "@/assets/models/sceneModels";
import { GRAVITY } from "@/constants/physics";
import {
  CLIP_RELOAD,
  SEAT_FRACTION,
  SINGLE_SECONDS,
} from "@/gameplay/equipment/boltAction";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";
import { RangeSession } from "../RangeSession";
import { drahovRig } from "./drahov";
import { boreY } from "./gunModels";
import { GunPose, ShotSpread } from "./gunPose";
import { drahovFinish } from "./drahovFinish";

function rifle() {
  const finish = drahovFinish();
  const rig = drahovRig(finish);
  onTestFinished(() => {
    rig.dispose();
    finish.dispose();
  });
  return { ...rig, finish };
}

it("keeps four broad flats and four shorter corner flats on the bolt arm", () => {
  const bolt = new Mesh(drahov.Bolt);
  const ray = new Raycaster();
  // Slice the start of the bend in bolt space. Measure each axis in
  // half-widths so the two unequal dimensions share one corner profile.
  const center = new Vector3(0.029, 0, -0.05558);
  const wide = new Vector3(0, -0.2455, -0.9694).multiplyScalar(0.00794);
  const narrow = new Vector3(0, -0.9694, 0.2455).multiplyScalar(0.00631);
  for (const [out, across] of [
    [wide, narrow],
    [narrow, wide],
  ]) {
    for (const side of [-1, 1]) {
      const extent = (offset: number) => {
        ray.ray.origin
          .copy(center)
          .addScaledVector(out, 1.4 * side)
          .addScaledVector(across, offset);
        ray.ray.direction.copy(out).normalize().multiplyScalar(-side);
        return 1.4 - ray.intersectObject(bolt)[0].distance / out.length();
      };
      for (const sign of [-1, 1]) {
        expect(extent(sign * 0.45)).toBeCloseTo(1, 2);
        // Beyond the little bevel, each clipped corner follows a straight line.
        expect(extent(sign * 0.74)).toBeCloseTo(0.875, 2);
        expect(extent(sign * 0.88)).toBeCloseTo(0.735, 2);
      }
    }
  }
});

it("keeps the bolt handle smooth around the bend and in one finish through the knob", () => {
  const bolt = new Mesh(drahov.Bolt);
  const ray = new Raycaster();
  // Sweep the outer elbow in bolt-local space. A pair of intersecting
  // cylinders produces a jump in the reflected light at the joint.
  const center = new Vector3(0.029, -0.01562, -0.05163);
  const up = new Vector3(0, 0.9694, -0.2455);
  const right = new Vector3(1, 0, 0);
  let previous: Vector3 | undefined;
  for (let degree = 0; degree <= 90; degree++) {
    const angle = (degree * Math.PI) / 180;
    const out = up
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(right, Math.sin(angle))
      .normalize();
    ray.set(center.clone().addScaledVector(out, 0.035), out.negate());
    const hit = ray.intersectObject(bolt)[0];
    expect(hit, String(degree)).toBeDefined();
    expect(Math.floor(hit.uv!.y * 8)).toBe(4);
    if (previous) expect(previous.angleTo(hit.normal!)).toBeLessThan(0.04);
    previous = hit.normal!;
  }
  const { position, uv } = drahov.Bolt.attributes;
  for (let i = 0; i < position.count; i++) {
    if (position.getX(i) > 0.025) expect(Math.floor(uv.getY(i) * 8)).toBe(4);
  }
});

it("samples the intended materials after glTF's vertical UV flip", () => {
  const finish = drahovFinish();
  onTestFinished(() => finish.dispose());
  const { width, height } = finish.image;
  const data = finish.image.data!;
  function sample(part: keyof typeof drahov, y: number, z: number) {
    const ray = new Raycaster(new Vector3(0.1, y, z), new Vector3(-1, 0, 0));
    const { x: u, y: v } = ray.intersectObject(new Mesh(drahov[part]))[0].uv!;
    const pixel =
      4 *
      (Math.floor(v * height) * width +
        Math.floor((u - Math.floor(u)) * width));
    return { rough: data[pixel + 1] / 255, metal: data[pixel + 2] / 255 };
  }
  const shoe = sample("Body", -0.078, 0.343);
  const casing = sample("Body", -0.014, -0.157);
  expect(shoe.metal).toBeLessThan(0.05);
  expect(shoe.rough).toBeGreaterThan(casing.rough);
  expect(casing.metal).toBeGreaterThan(0.8);
  for (const part of ["Bolt", "Distant"] as const) {
    const y = part === "Bolt" ? 0 : boreY;
    const shaft = sample(part, y + 0.006, -0.02);
    const knob = sample(part, y - 0.039, -0.045);
    for (const silver of [shaft, knob]) {
      // Soften the dark horizon reflection while retaining a tighter
      // highlight than the brushed casing.
      expect(silver.rough).toBeGreaterThan(0.18);
      expect(silver.rough).toBeLessThan(casing.rough);
      expect(silver.metal).toBeGreaterThan(0.75);
      expect(silver.metal).toBeLessThan(0.9);
    }
  }
  expect(sample("Round", 0, 0).metal).toBeGreaterThan(0.8);
});

it("uses the same fine cuts for relief and shadow while varying the silver polish", () => {
  const rig = rifle();
  const material = rig.pieces[0].material;
  assert(material instanceof MeshStandardMaterial);
  expect(material.aoMap).toBe(rig.finish);
  expect(material.bumpMap).toBe(rig.finish);
  expect(material.roughnessMap).toBe(rig.finish);
  const { width, height, data } = rig.finish.image;
  // The fifth strip covers the bolt and handle. Check along a single highlight.
  const start = 4 * width * Math.floor((height * 4.5) / 8);
  const row = data!.slice(start, start + 4 * width);
  for (const channel of [0, 1]) {
    const values = row.filter((_, i) => i % 4 === channel);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(12);
  }
});

it("keeps the B-36 guard, sight line, muzzle and chamber clear", () => {
  const mesh = new Mesh(drahov.Body);
  const ray = new Raycaster(new Vector3(0, boreY, -0.88), new Vector3(0, 0, 1));
  expect(ray.intersectObject(mesh)[0].point.z).toBeGreaterThan(
    WEAPONS.b36.muzzleZ + 0.02,
  );
  ray.ray.origin.x = 0.011;
  expect(ray.intersectObject(mesh)[0].point.z).toBeCloseTo(
    WEAPONS.b36.muzzleZ,
    4,
  );
  ray.set(new Vector3(0, 0.052, 0.4), new Vector3(0, 0, -1));
  expect(ray.intersectObject(mesh)[0].point.z).toBeCloseTo(-0.72, 2);
  ray.set(new Vector3(0.11, -0.071, -0.044), new Vector3(-1, 0, 0));
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  // Look into the barrel from the open action, then hit the raised lip.
  ray.set(new Vector3(0, boreY, -0.153), new Vector3(0, 0, -1));
  expect(ray.intersectObject(mesh)[0].point.z).toBeLessThan(-0.27);
  ray.ray.origin.x = 0.011;
  expect(ray.intersectObject(mesh)[0].point.z).toBeCloseTo(-0.207, 3);
  for (const z of [-0.12, -0.153, -0.184]) {
    ray.set(new Vector3(0, 0.18, z), new Vector3(0, -1, 0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeLessThan(-0.014);
  }
});

it("shows only the exposed rounds and feeds the top one into the chamber", () => {
  const rig = rifle();
  const eye = new Vector3();
  const rounds = rig.pieces.filter((m) => m.geometry === drahov.Round);
  const [top, next] = rounds;
  const count = () => rounds.filter((m) => m.visible).length;
  for (const ammo of [5, 4, 2, 1, 0]) {
    rig.update(eye, false, 1, "open", 0, false, ammo);
    expect(count()).toBe(Math.min(2, ammo));
  }
  rig.update(eye, true, 0.45, "extract", 0.45, true, 4);
  const low = top.position.y;
  rig.update(eye, true, 0.5, "close", 0, true, 4);
  expect(top.position.y).toBeGreaterThan(low);
  expect(top.position.y).toBeGreaterThan(next.position.y);
  expect(top.position.x).toBe(-next.position.x);
  const start = top.position.z;
  rig.update(eye, true, 0.67, "close", 0.17, true, 4);
  expect(top.position.x).toBeCloseTo(0);
  expect(top.position.y).toBeCloseTo(boreY);
  expect(new Box3().setFromObject(top).min.z).toBeLessThan(-0.21);
  expect(next.position.z).toBe(start);
  expect(next.position.y).toBeCloseTo(low);
  rig.update(eye, true, 0.7, "close", 0.2, true, 4);
  expect(count()).toBe(0);
  rig.update(eye.setZ(10), false, 2, "open", 1, true, 4);
  expect(count()).toBe(0);
});

it.each([true, false])(
  "seats a single cartridge without a jump (local %s)",
  (local) => {
    const rig = rifle();
    const eye = new Vector3();
    const [top, next, loose] = rig.pieces.filter(
      (m) => m.geometry === drahov.Round,
    );
    const seat = SINGLE_SECONDS * SEAT_FRACTION;
    rig.update(eye, local, 1, "single", seat - 0.00001, true, 2);
    expect(loose.visible).toBe(true);
    const incoming = loose.position.clone();
    const previous = top.position.clone();
    rig.update(eye, local, 1, "single", seat, true, 3);
    expect(loose.visible).toBe(false);
    expect(top.position.distanceTo(incoming)).toBeLessThan(0.0001);
    expect(next.position.distanceTo(previous)).toBeLessThan(0.0001);
  },
);

it("snaps the handle up, then accelerates into both stops between shots", () => {
  const rig = rifle();
  const bolt = rig.group.getObjectByName("Bolt")!;
  const eye = new Vector3();
  const sample = (age: number) =>
    rig.update(
      eye,
      true,
      age,
      age < 0.5 ? "extract" : "close",
      age < 0.5 ? age : age - 0.5,
      true,
    );
  sample(0.22);
  expect(bolt.rotation.z).toBe(0);
  sample(0.275);
  expect(bolt.rotation.z).toBeGreaterThan(1);
  sample(0.405);
  expect(bolt.position.z).toBe(0);
  sample(0.4525);
  expect(bolt.position.z).toBeCloseTo(0.123 * 0.25, 5);
  sample(0.5);
  expect(bolt.position.z).toBeCloseTo(0.123);
  sample(0.635);
  expect(bolt.position.z).toBeCloseTo(0.123 * 0.75, 5);
  sample(0.695);
  expect(bolt.position.z).toBeCloseTo(0);
  expect(bolt.rotation.z).toBeCloseTo(1.24);
  sample(0.9);
  expect(bolt.rotation.z).toBe(0);
});

it("fits all five rims inside the thin strip before the push", () => {
  const rig = rifle();
  rig.update(new Vector3(), true, 1, "clip", 0.9, true);
  const strip = new Box3().setFromObject(rig.group.getObjectByName("Clip")!);
  const size = strip.getSize(new Vector3());
  expect(size.z).toBeLessThan(0.008);
  expect(size.x).toBeLessThan(0.015);
  for (let i = 1; i <= 5; i++) {
    const round = new Box3().setFromObject(
      rig.group.getObjectByName("Round " + i)!,
    );
    expect(round.min.y).toBeGreaterThan(strip.min.y);
    expect(round.max.y).toBeLessThan(strip.max.y);
    expect(round.max.z).toBeLessThan(strip.max.z);
    expect(round.max.z).toBeGreaterThan(strip.min.z);
  }
});

it("matches the empty strip's free flight after an off-centre push, even as the rifle turns", async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  onTestFinished(() => world.free());
  world.timestep = 1 / 240;
  const rig = rifle();
  const clip = rig.group.getObjectByName("Clip")!;
  const eye = new Vector3();
  const step = (age: number) => rig.update(eye, true, 1, "clip", age, true);
  const centre = () =>
    clip.localToWorld(drahov.Clip.boundingBox!.getCenter(new Vector3()));
  step(CLIP_RELOAD.seated);
  const start = centre();
  // Use the exported strip's dimensions for the reference inertia. The
  // impulse is proportional to mass so only its application point matters
  // for the ratio of tumble to translation.
  const half = drahov.Clip.boundingBox!.getSize(new Vector3()).multiplyScalar(
    0.5,
  );
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setMass(0.006),
    body,
  );
  body.applyImpulseAtPoint(
    new Vector3(1.1, 0.9, 0.65).multiplyScalar(body.mass()),
    new Vector3(0, 0.0075, -0.00008),
    true,
  );
  rig.group.position.set(0.23, 0.04, -0.2);
  rig.group.rotation.y = 0.6;
  for (let frame = 1; frame <= 96; frame++) {
    world.step();
    if (frame % 8) continue;
    step(CLIP_RELOAD.seated + frame / 240);
    expect(clip.visible).toBe(true);
    const expected = new Vector3().copy(body.translation()).add(start);
    expect(centre().distanceTo(expected)).toBeLessThan(0.003);
    const rotation = new Quaternion().copy(body.rotation()).normalize();
    expect(
      clip.getWorldQuaternion(new Quaternion()).angleTo(rotation),
    ).toBeLessThan(0.01);
  }
  step(CLIP_RELOAD.clear);
  expect(clip.visible).toBe(false);
  step(0.85);
  expect(clip.visible).toBe(true);
  expect(clip.quaternion.w).toBeCloseTo(1);
  expect(clip.position.x).toBeCloseTo(0);
});

it("aligns the clip, seats the stack, then slides and turns the bolt in separate strokes", () => {
  const held = rifle(),
    peer = rifle();
  const eye = new Vector3();
  const visible = () => held.pieces.filter((m) => m.visible).map((m) => m.name);
  const bolt = held.group.getObjectByName("Bolt")!;
  held.update(eye, true, 0.27, "extract", 0.27, true);
  expect(bolt.rotation.z).toBeGreaterThan(1);
  expect(bolt.position.z).toBe(0);
  const clip = held.group.getObjectByName("Clip")!;
  const step = (age: number) =>
    held.update(
      eye,
      true,
      1,
      "clip",
      age,
      true,
      age >= CLIP_RELOAD.seated ? 5 : 0,
    );
  step(0.18);
  expect(clip.visible).toBe(false);
  step(0.45);
  expect(clip.position.x).toBeLessThan(-0.05);
  step(0.65);
  expect(clip.position.x).toBeGreaterThan(-0.01);
  expect(clip.position.x).toBeLessThan(0);
  step(0.8);
  const aligned = clip.position.y;
  expect(clip.position.x).toBeCloseTo(0);
  expect(visible()).toContain("Clip");
  expect(visible().filter((n) => n.startsWith("Round"))).toHaveLength(5);
  step(0.98);
  expect(clip.position.y).toBe(aligned);
  step(1.04);
  // Half the time uses only a quarter of the stroke. Finish at speed.
  expect(clip.position.y).toBeCloseTo(aligned - 0.00125, 5);
  step(1.07);
  expect(visible().filter((n) => n.startsWith("Round"))).toHaveLength(4);
  step(CLIP_RELOAD.seated - 0.00001);
  const last = held.group.getObjectByName("Round 5")!.position.clone();
  step(1.1);
  expect(clip.position.y).toBeLessThan(aligned);
  expect(visible().filter((n) => n.startsWith("Round"))).toHaveLength(2);
  expect(
    held.group.getObjectByName("Round 1")!.position.distanceTo(last),
  ).toBeLessThan(0.0001);
  step(1.4);
  expect(bolt.position.z).toBeGreaterThan(0.1);
  expect(peer.group.getObjectByName("Bolt")!.position.z).toBe(0);
  step(1.55);
  expect(visible()).toEqual([
    "Stock and action",
    "Bolt",
    "Trigger",
    "Round 1",
    "Round 2",
  ]);
  expect(bolt.position.z).toBeCloseTo(0.123);
  step(1.6375);
  expect(bolt.position.z).toBeCloseTo(0.123 * 0.75, 5);
  expect(bolt.rotation.z).toBeCloseTo(1.24);
  step(1.7);
  expect(visible()).toEqual(["Stock and action", "Bolt", "Trigger"]);
  expect(bolt.position.z).toBeCloseTo(0);
  expect(bolt.rotation.z).toBeCloseTo(1.24);
  step(1.9);
  expect(bolt.rotation.z).toBeCloseTo(1.24);
  step(1.95);
  expect(bolt.rotation.z).toBeCloseTo(1.24 * 0.75);
  step(2);
  expect(bolt.rotation.z).toBeCloseTo(0);
  held.update(eye, false, 1, "clip", 0.7, true);
  expect(visible()).toContain("Clip");
  expect(visible().filter((n) => n.startsWith("Round"))).toHaveLength(5);
  held.update(eye, false, 1, "single", 0.25, false);
  expect(visible()).toEqual(["Stock and action", "Bolt", "Trigger"]);
  held.update(eye.setZ(10), false, 2, "ready", 1, false);
  expect(visible()).toEqual(["Stock and action"]);
  expect(held.pieces[0].geometry).toBe(drahov.Distant);
  held.update(eye, true, 2, "ready", 1, true);
  expect(bolt.rotation.z).toBe(0);
  expect(bolt.position.z).toBe(0);
});

it.each([50, 65, 100])(
  "keeps the clip and both bolt strokes on screen at %i degrees",
  (fov) => {
    const rig = rifle();
    const range = new RangeSession();
    const camera = new PerspectiveCamera(fov, 16 / 9, 0.1, 2600);
    const pose = new GunPose(),
      state = freshWeapon("b36");
    const gun = {
      id: 26,
      ownerVersion: 0,
      reset: 0,
      state,
      lock: -1,
      spread: new ShotSpread(WEAPONS.b36, new Vector3(0, 0, -1)),
      whipUntil: 0,
      bob: 0,
      movementLag: new Vector3(),
      sprint: 0,
      sprinting: false,
      time: 0,
    };
    const step = (time: number, aspect = 16 / 9) => {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      gun.time = time;
      advanceWeapon(state, "b36", time, false, false);
      pose.solve(
        WEAPONS.b36,
        gun,
        camera,
        new Vector3(0, 0, -1),
        range,
        () => 20,
      );
      rig.group.position.copy(pose.position);
      rig.group.quaternion.copy(pose.rotation);
      rig.update(
        camera.position,
        true,
        time,
        state.bolt!.phase,
        time - state.bolt!.since,
        true,
        state.ammo,
      );
    };
    const check = (name: string, point = new Vector3()) => {
      const part = rig.group.getObjectByName(name)!;
      expect(part.visible).toBe(true);
      part.localToWorld(point).project(camera);
      expect(
        Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)),
        name,
      ).toBeLessThan(1);
    };
    step(0);
    // Leave a little stock between the bottom of the bolt cap and the frame.
    const rim = new Vector3(0, -0.016, 0.013);
    check("Bolt", rim);
    expect(rim.y).toBeGreaterThan(-0.98);
    expect(rim.y).toBeLessThan(-0.75);
    state.ammo = 1;
    advanceWeapon(state, "b36", 0, true, true);
    const knob = new Vector3(0.045, -0.039, -0.045);
    for (const aspect of [16 / 9, 4 / 3, 9 / 16]) {
      step(0.5, aspect);
      check("Bolt", knob.clone());
    }
    step(0.55);
    check("Bolt", knob.clone());
    reloadWeapon(state, "b36", 0.6);
    step(0.6 + 0.7);
    check("Clip");
    check("Round 1");
    check("Round 5");
    const clip = rig.group.getObjectByName("Clip")!;
    const centre = () =>
      clip.localToWorld(drahov.Clip.boundingBox!.getCenter(new Vector3()));
    step(0.6 + CLIP_RELOAD.seated);
    const start = centre();
    step(0.6 + CLIP_RELOAD.seated + 0.13);
    check("Clip");
    check("Round 1");
    const rise = centre().sub(start);
    expect(rise.y).toBeGreaterThan(0.06);
    expect(rise.y).toBeLessThan(0.1);
    expect(rise.x).toBeGreaterThan(0);
    expect(rise.x).toBeLessThan(0.14);
    step(0.6 + 1.38);
    expect(centre().y).toBeLessThan(start.y);
    expect(centre().project(camera).x).toBeGreaterThan(
      rig.group
        .getObjectByName("Bolt")!
        .localToWorld(knob.clone())
        .project(camera).x,
    );
    step(0.6 + CLIP_RELOAD.clear - 0.01);
    expect(clip.visible).toBe(true);
    expect(
      new Box3().setFromObject(clip).applyMatrix4(camera.projectionMatrix).max
        .y,
    ).toBeLessThan(-1);
    for (const age of [1.55, 1.7, 1.9, 2]) {
      step(0.6 + age);
      check("Bolt", knob.clone());
    }
  },
);
