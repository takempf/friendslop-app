import { Box3, Matrix4, PerspectiveCamera, Texture, Vector3 } from "three";
import { expect, it, onTestFinished } from "vitest";
import { SWING } from "@/gameplay/equipment/revolver";
import {
  WEAPONS,
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  type WeaponId,
} from "@/gameplay/equipment/weapons";
import { RangeSession } from "../RangeSession";
import { boreY, gunModel } from "./gunModels";
import { GunPose, ShotSpread } from "./gunPose";
import { kestrelRig } from "./kestrel";
import { kestrelFinish } from "./kestrelFinish";

const forward = new Vector3(0, 0, -1);
function* views(key: WeaponId) {
  for (const aspect of [16 / 9, 1945 / 1080, 1080 / 1945]) {
    // Include the sprint extension above the 100° settings maximum.
    for (let fov = 50; fov <= 108; fov++) {
      const camera = new PerspectiveCamera(fov, aspect, 0.1, 2600);
      yield camera;
      if (key === "dragon" && fov === 50) {
        camera.zoom = 2;
        camera.updateProjectionMatrix();
        yield camera;
      }
    }
  }
}

// Preview halfway between simulation ticks too, including the last
// frame before a change of phase. A trigger press can shorten the cycle.
function* reload(
  key: WeaponId,
  camera: PerspectiveCamera,
  ammo = 0,
  interrupt = false,
) {
  const def = WEAPONS[key],
    state = freshWeapon(key);
  const gun = {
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
  const pose = new GunPose(),
    range = new RangeSession();
  state.ammo = ammo;
  state.bolt?.resume(state, undefined, 0);
  if (state.revolver) {
    state.revolver.spent = def.magazine - ammo;
    state.revolver.head = state.revolver.spent % def.magazine;
  }
  pose.solve(def, gun, camera, forward, range, () => 10);
  yield { time: 0, state, pose, ready: true };
  reloadWeapon(state, key, 0);
  const end = Math.ceil(state.reloadUntil * 120);
  for (let frame = 0; state.reloadUntil && frame <= end; frame++) {
    const time = frame / 120;
    if (frame % 2 === 0) {
      gun.time = time;
      const press =
        interrupt &&
        frame ===
          Math.round((SWING.open + SWING.extraction + SWING.line) * 120);
      advanceWeapon(state, key, time, press, press);
    }
    pose.solve(def, gun, camera, forward, range, () => 10, time - gun.time);
    yield { time, state, pose, ready: false };
  }
}

it.each(Object.keys(WEAPONS) as WeaponId[])(
  "keeps the %s below ready and clear of the reticle throughout reloading",
  (key) => {
    const def = WEAPONS[key];
    const { center, halfSize } = gunModel(key);
    const corners = Array.from({ length: 8 }, (_, i) =>
      new Vector3().fromArray(
        center.map((v, j) => v + halfSize[j] * (i & (1 << j) ? 1 : -1)),
      ),
    );
    const p = new Vector3();
    for (const camera of views(key)) {
      let ready = 0,
        muzzle = 0,
        rise = 0,
        drop = 0,
        top = -Infinity,
        nearest = Infinity;
      for (const { ready: atRest, pose } of reload(key, camera)) {
        // Track the bore above the grip separately from the muzzle so
        // a steeper tilt can't hide the hand rising towards the eye.
        p.set(0, def.boreY ?? boreY, 0)
          .applyQuaternion(pose.rotation)
          .add(pose.position);
        nearest = Math.min(nearest, -p.z);
        const y = p.project(camera).y;
        const tip = p.copy(pose.muzzle).project(camera).y;
        if (atRest) {
          ready = y;
          muzzle = tip;
        }
        rise = Math.max(rise, y - ready, tip - muzzle);
        drop = Math.max(drop, ready - y);
        // Stay below the central 4% band. Use clip coordinates before
        // perspective division since a stock can extend behind the eye.
        for (const c of corners) {
          p.copy(c).applyQuaternion(pose.rotation).add(pose.position);
          top = Math.max(
            top,
            p.y * camera.projectionMatrix.elements[5] - 0.04 * p.z,
          );
        }
      }
      const view = `${key} at ${camera.fov}° × ${camera.zoom} aspect ${camera.aspect}`;
      // NDC covers two units. Allow 1% of screen height for the seat tap.
      expect(rise, view).toBeLessThan(0.02);
      expect(drop, view).toBeGreaterThan(0.04);
      expect(top, view).toBeLessThan(0);
      expect(nearest, view).toBeGreaterThanOrEqual(-def.hold[2] * 0.84 - 1e-8);
    }
  },
);

it.each([
  { ammo: 0, interrupt: false },
  { ammo: 4, interrupt: false },
  { ammo: 2, interrupt: true },
])(
  "frames the Kestrel drum and loading stroke with $ammo live, interrupt $interrupt",
  ({ ammo, interrupt }) => {
    const map = new Texture();
    const rig = kestrelRig(kestrelFinish(map, map, map));
    onTestFinished(() => {
      rig.dispose();
      map.dispose();
    });
    const work = [rig.drum, rig.extractor, rig.loader, ...rig.rounds];
    const projection = new Matrix4(),
      box = new Box3(),
      center = new Vector3();
    for (const camera of views("kestrel")) {
      let edge = 0,
        near = Infinity,
        face = 1,
        top = -Infinity,
        entry = -Infinity;
      for (const { time, state, pose } of reload(
        "kestrel",
        camera,
        ammo,
        interrupt,
      )) {
        const r = state.revolver!;
        rig.group.position.copy(pose.position);
        rig.group.quaternion.copy(pose.rotation);
        rig.update(
          camera.position,
          true,
          true,
          Infinity,
          time,
          undefined,
          state,
        );
        rig.group.updateMatrixWorld();
        const age = time - r.since;
        const loading = r.phase === "loader" || r.phase === "single";
        // The loader and loose rounds enter from out of frame. Once
        // aligned, their whole axial stroke must fit, including the rims.
        const axial =
          loading &&
          (r.phase === "loader"
            ? age >= SWING.aligned && age <= SWING.clear
            : age >= SWING.line);
        const open =
          loading ||
          r.phase === "eject" ||
          (r.phase === "open" && age >= SWING.pop) ||
          (r.phase === "close" && age <= SWING.swingIn);
        if (open)
          face = Math.min(
            face,
            pose.forward.dot(rig.drum.getWorldPosition(center).normalize()),
          );
        for (const part of work) {
          if (!part.visible) continue;
          if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
          projection.multiplyMatrices(
            camera.projectionMatrix,
            part.matrixWorld,
          );
          box.copy(part.geometry.boundingBox!).applyMatrix4(projection);
          // A wider arc must still start clear of the screen on the
          // first frame, before the loader or a loose round rises into view.
          if (
            loading &&
            age < 1e-7 &&
            (part === rig.loader ||
              (r.phase === "loader"
                ? rig.rounds.includes(part)
                : part ===
                  rig.rounds[(r.head + state.ammo) % rig.rounds.length]))
          )
            entry = Math.max(entry, Math.min(box.max.x, box.max.y));
          near = Math.min(near, box.min.z);
          if (open && (!loading || axial || part === rig.drum)) {
            edge = Math.max(edge, -box.min.x, box.max.x, -box.min.y);
            top = Math.max(top, box.max.y);
          }
        }
      }
      const view = camera.fov + "° aspect " + camera.aspect;
      expect(Number.isFinite(entry), view).toBe(true);
      expect(entry, view).toBeLessThan(-1);
      expect(top, view).toBeLessThan(-0.04);
      expect(near, view).toBeGreaterThan(-1);
      expect(edge, view).toBeLessThan(1);
      expect(face, view).toBeGreaterThan(0.85);
    }
  },
);
