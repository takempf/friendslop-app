import RAPIER from "@dimforge/rapier3d-compat";
import {
  Box3,
  Mesh,
  InstancedMesh,
  Matrix4,
  Quaternion,
  PerspectiveCamera,
  Texture,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
} from "three";
import { it, expect, onTestFinished } from "vitest";
import { GRAVITY } from "@/constants/physics";
import { kestrel } from "@/assets/models/sceneModels";
import { SWING as S } from "@/gameplay/equipment/revolver";
import {
  advanceWeapon,
  reloadWeapon,
  freshWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";
import { RangeSession } from "../RangeSession";
import { GunPose, ShotSpread } from "./gunPose";
import { BrassMotion, releaseAge } from "./brassMotion";
import { Casings, type BrassBatch } from "./casings";
import { caseHalfLength, kestrelRig } from "./kestrel";
import { kestrelFinish } from "./kestrelFinish";

// Use the indexed, shipped surfaces in millimetres. The clearances
// between a case, its counterbore and the star are smaller than a pixel.
it("clears the frame, crane, chamber mouths and extractor through both reloads at 240 Hz", async () => {
  await RAPIER.init();
  const world = new RAPIER.World(new Vector3());
  const maps = [new Texture(), new Texture(), new Texture()] as const;
  const gun = kestrelRig(kestrelFinish(...maps));
  onTestFinished(() => {
    world.free();
    gun.dispose();
    maps.forEach((m) => m.dispose());
  });
  function shape(g: BufferGeometry) {
    return new RAPIER.TriMesh(
      Float32Array.from(g.attributes.position.array, (v) => v * 1000),
      Uint32Array.from(g.index!.array),
    );
  }
  const meshes = new Map(Object.values(kestrel).map((g) => [g, shape(g)]));
  const colliders = new Map(
    [...meshes].map(([g, shape]) => [
      g,
      world.createCollider(new RAPIER.ColliderDesc(shape)),
    ]),
  );
  const bounds = new Map(
    [...meshes.keys()].map((g) => [
      g,
      new Box3().setFromBufferAttribute(
        g.attributes.position as BufferAttribute,
      ),
    ]),
  );
  const box = new Box3(),
    relative = new Matrix4(),
    rotation = new Quaternion(),
    offset = new Vector3();
  const camera = new PerspectiveCamera(65, 16 / 9, 0.1, 2600);
  const eye = camera.position;
  const def = WEAPONS.kestrel;
  const inverse = new Matrix4();
  const forward = new Vector3(0, 0, -1);
  const release = S.open + S.eject + releaseAge;
  // Compare the left and right derivatives of the rendered centres at
  // detachment. The instance matrix origin is on the rim.
  const trace = Array.from({ length: 6 }, () =>
    Array.from({ length: 5 }, () => new Vector3()),
  );
  const incoming = new Vector3(),
    outgoing = new Vector3();
  const others = Array.from(
    { length: 6 },
    () => new Mesh(kestrel.Case, gun.drum.material),
  );
  let time = 0;
  function check(fixed: Mesh, moving: Mesh) {
    relative.copy(fixed.matrix).invert().multiply(moving.matrix);
    // Rapier rebuilds the moving mesh on every query. Most pairs are
    // nowhere near each other, and parts in separate boxes can't touch.
    box.copy(bounds.get(moving.geometry)!).applyMatrix4(relative);
    if (!box.intersectsBox(bounds.get(fixed.geometry)!)) return;
    offset.setFromMatrixPosition(relative).multiplyScalar(1000);
    rotation.setFromRotationMatrix(relative);
    if (
      colliders
        .get(fixed.geometry)!
        .intersectsShape(meshes.get(moving.geometry)!, offset, rotation)
    )
      throw new Error(fixed.name + " x " + moving.name + " at " + time);
  }
  const [frame, crane, drum] = gun.pieces;
  const free = new Mesh(kestrel.Case, drum.material);
  free.name = "Flying case";
  const brass = new InstancedMesh(kestrel.Case, drum.material, 6);
  onTestFinished(() => {
    brass.dispose();
  });
  for (const path of [
    "still",
    "left",
    "right",
    "up",
    "down",
    "stop",
    "reverse",
    "strafe",
    "jump",
  ]) {
    for (const ammo of [0, 4]) {
      const sim = new Casings(world, RAPIER.Ray);
      const state = freshWeapon("kestrel"),
        r = state.revolver!;
      const pose = new GunPose(),
        range = new RangeSession(),
        motion = new BrassMotion(),
        batch: BrassBatch = {};
      const held = {
        id: 0,
        ownerVersion: 0,
        reset: 0,
        lock: -1,
        whipUntil: 0,
        spread: new ShotSpread(def, forward),
        bob: 0,
        time: 0,
        sprint: 0,
        sprinting: false,
        movementLag: new Vector3(),
        state,
      };
      state.ammo = ammo;
      r.spent = 6 - ammo;
      r.head = r.spent % 6;
      reloadWeapon(state, "kestrel", 0);
      for (let i = 0; i <= state.reloadUntil * 240; i++) {
        time = i / 240;
        const dt = time - release;
        const left = path === "left" || path === "strafe";
        const yaw = left
          ? dt
          : path === "right"
            ? -dt
            : path === "stop"
              ? Math.min(0, dt)
              : path === "reverse"
                ? -Math.abs(dt)
                : 0;
        camera.rotation.set(
          Math.PI * (path === "up" ? dt : path === "down" ? -dt : 0),
          yaw * Math.PI,
          0,
        );
        eye.set(
          path === "strafe" ? dt * 2.5 : 0,
          path === "jump" ? 1.6 + dt * 2 + (GRAVITY * dt * dt) / 2 : 1.6,
          0,
        );
        if (i % 4 === 0) {
          held.time = time;
          advanceWeapon(state, "kestrel", time, false, false);
          range.update(time + 100, eye, "kestrel");
        }
        const t = time - r.since;
        const age = time - S.open - S.eject;
        if (age > 0.5 && path !== "still") break;
        camera.getWorldDirection(forward);
        pose.solve(
          def,
          held,
          camera,
          forward,
          range,
          () => 10,
          time - held.time,
        );
        gun.group.position.copy(pose.position);
        gun.group.quaternion.copy(pose.rotation);
        gun.update(eye, true, true, 100, time, undefined, state);
        gun.group.updateMatrixWorld();
        if (i % 4 === 0) {
          if (r.cue === "eject")
            for (let slot = 1; slot <= r.ejected; slot++)
              sim.eject(
                "mesh-" + slot,
                time,
                "kestrel",
                pose.position,
                pose.forward,
                new Vector3(1, 0, 0).applyQuaternion(pose.rotation).toArray(),
                undefined,
                -slot,
                gun.ejector,
                undefined,
                batch,
              );
          if (Math.abs(dt) < 1e-8)
            batch.release = {
              position: pose.position.clone(),
              rotation: pose.rotation.clone(),
              ...motion.at(
                i / 4,
                camera,
                pose.position,
                pose.rotation,
                range.playerVelocity,
                "kestrel",
              ),
            };
          motion.record(i / 4, camera, pose.position, pose.rotation);
        }
        if (age >= -1e-8 && age <= 0.5) {
          sim.advance(time, () => {}, undefined, brass);
          expect(brass.count).toBe(6 - ammo);
          inverse.copy(gun.group.matrixWorld).invert();
          for (let j = 0; j < brass.count; j++) {
            brass.getMatrixAt(j, free.matrix);
            const sample = i - Math.round(release * 240) + 2;
            if (sample >= 0 && sample <= 4) {
              const points = trace[j];
              points[sample]
                .set(0, 0, -caseHalfLength)
                .applyMatrix4(free.matrix);
              if (sample === 4) {
                const [a, b, c, d, e] = points;
                incoming
                  .copy(c)
                  .multiplyScalar(3)
                  .addScaledVector(b, -4)
                  .add(a)
                  .multiplyScalar(120);
                outgoing
                  .copy(c)
                  .multiplyScalar(-3)
                  .addScaledVector(d, 4)
                  .sub(e)
                  .multiplyScalar(120);
                // Even the top cases should crest by detachment when
                // standing, then accelerate down past the cylinder.
                if (path === "still")
                  expect(outgoing.y, "case " + j).toBeLessThan(0.02);
                expect(incoming.distanceTo(outgoing), path).toBeLessThan(0.003);
              }
            }
            if (path === "still" && sample === 2 + 24) {
              // After 100 ms even the highest case must have dropped
              // over a case length in the standing first-person view.
              const y = offset
                .set(0, 0, -caseHalfLength)
                .applyMatrix4(free.matrix).y;
              expect(trace[j][2].y - y).toBeGreaterThan(2 * caseHalfLength);
            }
            free.matrix.premultiply(inverse);
            for (const part of gun.pieces) if (part.visible) check(part, free);
            for (let k = 0; k < j; k++) check(others[k], free);
            others[j].matrix.copy(free.matrix);
          }
        }
        if (path !== "still") continue;
        const swinging =
          (r.phase === "open" && t >= S.swing) ||
          (r.phase === "close" && t <= S.latch);
        if (swinging) {
          check(frame, drum);
          check(crane, drum);
          check(frame, gun.extractor);
        }
        if (gun.loader.visible) {
          for (const part of [frame, crane, drum, gun.extractor])
            check(part, gun.loader);
        }
        for (const round of gun.rounds) {
          if (!round.visible) continue;
          if (swinging) check(frame, round);
          if (
            r.phase === "eject" ||
            r.phase === "single" ||
            r.phase === "loader"
          ) {
            if (
              round.position.z === drum.position.z + 0.0015 &&
              !gun.loader.visible
            )
              continue;
            for (const part of [frame, crane, drum, gun.extractor])
              check(part, round);
            if (gun.loader.visible) check(gun.loader, round);
          }
        }
      }
    }
    if (path === "still") expect(gun.rounds.every((r) => r.visible)).toBe(true);
  }
}, 30000);
