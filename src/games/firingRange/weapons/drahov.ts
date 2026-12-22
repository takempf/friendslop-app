import {
  Group,
  MathUtils,
  Matrix4,
  Quaternion,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type BufferGeometry,
  type Texture,
} from "three";
import { GRAVITY } from "@/constants/physics";
import { drahov } from "@/assets/models/sceneModels";
import {
  CLIP_RELOAD,
  CLOSE_SECONDS,
  OPEN_SECONDS,
  SEAT_FRACTION,
  SINGLE_SECONDS,
} from "@/gameplay/equipment/boltAction";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import { drive, snap, BOLT_MOTION } from "./drahovMotion";
import { boreY } from "./gunModels";

const smooth = MathUtils.smoothstep;
const stripBase = 0.026;
const stripTravel = 0.005;
const loadingZ = -0.153;
const topY = 0.014;
const underBoltY = -0.002;
const stackStep = 0.008;
const stripPitch = 0.014;
const stripPush =
  stripBase - stripTravel + (WEAPONS.b36.magazine - 0.5) * stripPitch - topY;
// The bolt face meets the back of the top cartridge here on its return.
const feedTravel = 0.08815;

function stackX(count: number) {
  return count % 2 ? 0.0052 : -0.0052;
}

// Release velocities in rifle space (m/s and rad/s). A 240 Hz Rapier
// pass with a push 7.5 mm above centre cleared the stock and open bolt.
const stripVelocity = new Vector3(1.1, 0.9, 0.65);
const stripAxis = new Vector3(11.673, -3.985, -18.93);
const angularSpeed = stripAxis.length();
stripAxis.normalize();

// Geometry is shared by the three pickups. Each one owns its bolt clock
// and its transient loading props, even when another player holds it.
export function drahovRig(finish: Texture, environment?: Texture) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 1,
    metalnessMap: finish,
    roughnessMap: finish,
    bumpMap: finish,
    bumpScale: 0.34,
    aoMap: finish,
    aoMapIntensity: 0.7,
    envMapIntensity: 0.8,
    envMap: environment ?? null,
  });
  const group = new Group();
  group.name = WEAPONS.b36.name;
  const pieces: Mesh[] = [];
  function piece(name: string, geometry: BufferGeometry) {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    pieces.push(mesh);
    group.add(mesh);
    return mesh;
  }
  const body = piece("Stock and action", drahov.Body);
  const bolt = piece("Bolt", drahov.Bolt);
  bolt.position.y = boreY;
  const trigger = piece("Trigger", drahov.Trigger);
  trigger.position.set(0, -0.04925, -0.02014);
  const clip = piece("Clip", drahov.Clip);
  clip.visible = false;
  const rounds = Array.from({ length: WEAPONS.b36.magazine }, (_, i) => {
    const mesh = piece("Round " + (i + 1), drahov.Round);
    mesh.visible = false;
    return mesh;
  });
  const position = new Vector3();
  if (!drahov.Clip.boundingBox) drahov.Clip.computeBoundingBox();
  const centre = drahov.Clip.boundingBox!.getCenter(new Vector3());
  const launch = new Matrix4();
  const inverse = new Matrix4();
  const tumble = new Quaternion();
  let inFlight = false;

  // Only the first two staggered cases are exposed. Use the same meshes
  // that just left the clip so a reload never draws a second stack.
  function showMagazine(ammo: number, closing: boolean, press: number) {
    if (ammo <= 0 || bolt.position.z === 0) return;
    const rise = smooth(bolt.position.z, feedTravel, 0.118);
    const advance = closing ? Math.max(0, feedTravel - bolt.position.z) : 0;
    const align = smooth(advance, 0, 0.019);
    const x = stackX(ammo);
    const y = closing ? topY : MathUtils.lerp(underBoltY, topY, rise);
    const first = rounds[0];
    first.visible = true;
    first.position.set(
      x * (1 - align),
      MathUtils.lerp(y - press * stackStep, boreY, align),
      loadingZ - advance,
    );
    first.rotation.z = 0;
    if (ammo > 1) {
      const next = rounds[1];
      next.visible = true;
      // The following round stays under the bolt as the first one feeds.
      const nextY = closing
        ? MathUtils.lerp(underBoltY, topY - stackStep, rise)
        : y - (1 + press) * stackStep;
      next.position.set(-x, nextY, loadingZ);
      next.rotation.z = 0;
    }
  }

  // After release the strip is in free flight. Sample the centre of mass
  // from the seat cue so a frame stall or a turn can't drag it with the gun.
  function ejectStrip(time: number) {
    if (!inFlight) launch.copy(group.matrixWorld);
    inFlight = true;
    inverse.copy(group.matrixWorld).invert();
    clip.position
      .set(0, stripBase - stripTravel, loadingZ)
      .add(centre)
      .addScaledVector(stripVelocity, time)
      .applyMatrix4(launch);
    clip.position.y += 0.5 * GRAVITY * time * time;
    clip.position.applyMatrix4(inverse);
    clip.quaternion
      .setFromRotationMatrix(inverse.multiply(launch))
      .multiply(tumble.setFromAxisAngle(stripAxis, angularSpeed * time));
    clip.position.sub(position.copy(centre).applyQuaternion(clip.quaternion));
  }

  return {
    group,
    pieces,
    dispose: () => material.dispose(),
    update(
      eye: Vector3,
      local: boolean,
      shotAge: number,
      phase: unknown,
      age: number,
      held: boolean,
      ammo = 0,
    ) {
      const distance = group.getWorldPosition(position).distanceToSquared(eye);
      const near = local || distance < (bolt.visible ? 49 : 36);
      body.geometry = near ? drahov.Body : drahov.Distant;
      bolt.visible = trigger.visible = near;
      const full = phase === "clip";
      clip.visible =
        near &&
        held &&
        full &&
        age >= CLIP_RELOAD.approach &&
        age < CLIP_RELOAD.clear;
      const flying = clip.visible && age >= CLIP_RELOAD.seated;
      if (!flying) inFlight = false;
      for (const round of rounds) round.visible = false;
      if (!near) return;
      trigger.rotation.x =
        shotAge < 0 ? 0 : -0.23 * (1 - smooth(shotAge, 0.05, 0.15));
      let lift = 0,
        travel = 0;
      if (phase === "extract" || phase === "lift") {
        lift = snap(age, BOLT_MOTION.lift, BOLT_MOTION.raised);
        travel = drive(age, BOLT_MOTION.pull, OPEN_SECONDS);
      } else if (phase === "close") {
        travel = 1 - drive(age, BOLT_MOTION.ram, BOLT_MOTION.forward);
        lift = 1 - drive(age, BOLT_MOTION.turn, CLOSE_SECONDS);
      } else if (full) {
        travel = 1 - drive(age, CLIP_RELOAD.ram, CLIP_RELOAD.forward);
        lift = 1 - drive(age, CLIP_RELOAD.turn, CLIP_RELOAD.shut);
      } else if (phase === "open" || phase === "single") {
        lift = travel = 1;
      }
      bolt.rotation.z = 1.24 * lift;
      bolt.position.z = 0.123 * travel;
      if (!clip.visible || flying) {
        const t = age / SINGLE_SECONDS;
        const inserting =
          held && phase === "single" && age < SINGLE_SECONDS * SEAT_FRACTION;
        const press = inserting ? drive(t, 0.45, SEAT_FRACTION) : 0;
        showMagazine(ammo, phase === "close" || full, press);
        if (inserting) {
          // Lift the loose cartridge from below the left edge, then
          // clear the side of the receiver before pressing it home.
          const approach = 1 - smooth(t, 0, 0.42);
          const lift = approach * (0.12 - (local ? 0.32 : 0.16) * approach);
          const round = rounds[2];
          round.visible = true;
          round.position.set(
            -0.14 * approach + stackX(ammo + 1) * press,
            MathUtils.lerp(0.033, topY, press) + lift,
            loadingZ,
          );
          round.rotation.z = 0;
        }
        if (flying) ejectStrip(age - CLIP_RELOAD.seated);
        return;
      }

      const { approach, aligned, push, seated } = CLIP_RELOAD;
      // Keep all five rims inside the strip as it squares up, then let the
      // stack slide through it. The strip only dips a little under the push.
      const incoming = 1 - snap(age, approach + 0.16, aligned);
      const press = drive(age, push, seated);
      const below = (1 - smooth(age, approach, approach + 0.29)) ** 2;
      const x = -0.21 * incoming;
      const y = 0.068 * incoming - (local ? 0.72 : 0.22) * below;
      const tilt = 0.28 * incoming;
      clip.rotation.set(0, 0, tilt);
      const base = stripBase - stripTravel * press;
      clip.position.set(x, base + y, loadingZ);
      const dx = -Math.sin(tilt);
      const dy = Math.cos(tilt);
      for (let i = 0; i < rounds.length; i++) {
        const round = rounds[i];
        const offset = (i + 0.5) * stripPitch - stripPush * press;
        const level = base + offset;
        const stagger = 1 - smooth(level, topY, stripBase - stripTravel);
        const seat = topY - (rounds.length - 1 - i) * stackStep;
        round.visible = level > -0.007;
        round.rotation.z = tilt;
        round.position.set(
          x + dx * offset + stagger * stackX(i + 1),
          clip.position.y + dy * offset + Math.max(0, seat - level),
          loadingZ,
        );
      }
    },
  };
}
