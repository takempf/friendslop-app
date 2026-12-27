import {
  Group,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  Vector3,
  type Texture,
} from "three";
import { ownerAge } from "@/engine/networking/motion";
import type { WeaponState } from "@/gameplay/equipment/weapons";
import { settle, tap } from "@/gameplay/equipment/poseMotion";
import type { kestrelFinish } from "./kestrelFinish";
import { kestrel } from "@/assets/models/sceneModels";
import {
  CHAMBERS,
  SWING,
  chamberIndex,
  roundCount,
} from "@/gameplay/equipment/revolver";

const swing = 1.55;
const step = (2 * Math.PI) / CHAMBERS;
const hinge = new Vector3(-0.012, -0.027, -0.056);
const axis = new Vector3(0, 0, 1);
const lift = 0.034;
const pitchRadius = 0.01445;
export const caseHalfLength = 0.01632;

// The wrist starts the roll first. Inertia keeps the drum out until
// the frame catches up, then the latch arrests it at nonzero speed.
function closingSwing(t: number) {
  const u = MathUtils.clamp((SWING.latch - t) / 0.1, 0, 1);
  return u * (1 + u * (1 - u));
}

function drumCenter(out: Vector3, angle: number) {
  return out.set(0.012, 0.0306, 0.0435).applyAxisAngle(axis, angle).add(hinge);
}

// Position of a spent case's centre just as its mouth clears the cylinder.
// Slot -1 is the most recent shot, irrespective of the current index.
export function ejectionOrigin(slot: number) {
  const angle = slot * step - swing;
  return drumCenter(new Vector3(), swing).add(
    new Vector3(
      pitchRadius * Math.sin(angle),
      pitchRadius * Math.cos(angle),
      0.0015 + lift - caseHalfLength,
    ),
  );
}

// Arc up from below the left edge, clear of the near plane. Square up
// behind the drum before the axial push. The empty loader retraces the arc.
function approach(p: Vector3, away: number) {
  p.x -= 0.19 * away;
  p.y -= 0.265 * away;
  p.z -= 0.085 * away * away;
}

export function kestrelRig(
  finish: ReturnType<typeof kestrelFinish>,
  environment?: Texture,
) {
  const material = new MeshPhysicalMaterial({
    vertexColors: true,
    metalness: 1,
    ...finish,
    envMap: environment ?? null,
  });
  const group = new Group();
  group.name = "Hadley Match Kestrel";
  function piece(name: string, part: keyof typeof kestrel) {
    const mesh = new Mesh(kestrel[part], material);
    mesh.castShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  }
  const body = piece("Frame", "Body");
  const crane = piece("Crane", "Crane");
  crane.position.copy(hinge);
  const drum = piece("Cylinder", "Cylinder");
  const hammer = piece("Hammer", "Hammer");
  hammer.position.set(0, 0.00905, 0.016);
  const trigger = piece("Trigger", "Trigger");
  trigger.position.set(0, -0.027, -0.016);
  const loader = piece("Speedloader", "Loader");
  const rounds = Array.from({ length: CHAMBERS }, (_, i) =>
    piece("Chamber " + (i + 1), "Round"),
  );
  const extractor = piece("Extractor", "Extractor");
  const pieces = [
    body,
    crane,
    drum,
    hammer,
    trigger,
    loader,
    ...rounds,
    extractor,
  ];
  const pos = new Vector3();
  return {
    group,
    pieces,
    rounds,
    loader,
    drum,
    extractor,
    crane,
    dispose: () => material.dispose(),
    update(
      camera: Vector3,
      local: boolean,
      held: boolean,
      age: number,
      now: number,
      data?: Record<string, unknown>,
      state?: WeaponState,
      offsetMs = 0,
    ) {
      const near =
        local ||
        group.getWorldPosition(pos).distanceToSquared(camera) <
          (body.geometry === kestrel.Body ? 49 : 36);
      body.geometry = near ? kestrel.Body : kestrel.Distant;
      for (let i = 1; i < pieces.length; i++) pieces[i].visible = near;
      if (!near) return;
      const action = state?.revolver;
      const t = action
        ? now - action.since
        : ownerAge(now, data?.swingAt, offsetMs);
      const requested = action?.phase ?? data?.swingPhase;
      // A missing final packet must not strand a loader or an open crane.
      const phaseSeconds =
        requested === "loader"
          ? SWING.loader
          : requested === "open"
            ? SWING.open
            : SWING.insert;
      const phase = held && t <= phaseSeconds + 0.25 ? requested : undefined;
      const seated = action?.seated ?? data?.seated === true;
      const open =
        phase === "open"
          ? settle(t, 0.083, 0.215) + 0.024 * tap(t, 0.174, 0.21, 0.293)
          : phase === "close"
            ? seated
              ? 0
              : closingSwing(t)
            : phase === "single" || phase === "loader"
              ? 1
              : 0;
      const ammo =
        state?.ammo ??
        (data?.ammo === undefined ? CHAMBERS : roundCount(data.ammo));
      const spent = action?.spent ?? roundCount(data?.spent, CHAMBERS - ammo);
      const head = action?.head ?? chamberIndex(data?.chamber);
      // The logical head advances at ignition. Keep the drum in its
      // previous detent through the hammer fall, then catch the next stop.
      const cycle =
        age >= 0
          ? 1 - settle(age, 0.031, 0.125) - 0.012 * tap(age, 0.1, 0.123, 0.154)
          : 0;
      trigger.rotation.x =
        0.23 * settle(age, 0, 0.01) * (1 - settle(age, 0.046, 0.168));
      hammer.rotation.x =
        -0.37 * settle(age, 0, 0.014) * (1 - settle(age, 0.023, 0.119));
      crane.rotation.z = swing * open;
      drumCenter(drum.position, crane.rotation.z);
      drum.rotation.z = crane.rotation.z + (head - cycle) * step;
      extractor.rotation.copy(drum.rotation);
      extractor.position.copy(drum.position);
      // Only a full unload lifts the entire star. Partial reloads leave
      // the live rounds seated and draw just the spent cases.
      if (phase === "open" && !ammo) {
        extractor.position.z +=
          0.012 *
          (1 - settle(SWING.eject - t, 0, 0.089)) *
          (1 - settle(t, SWING.eject, SWING.eject + 0.095));
      }
      const loading = phase === "loader";
      // Approach from the left, square up behind the mouths, then travel
      // axially. A delayed checkpoint cannot seat a round on its own.
      const duration = loading ? SWING.release : SWING.seat;
      const u = Math.min(t / duration, 1);
      const away = 1 - settle(u, 0, 0.59);
      const travel = 0.045 * settle(1 - u, 0, 0.41);
      loader.visible = loading;
      if (loading) {
        const exit = settle(t, SWING.release + 0.018, SWING.loader);
        loader.rotation.z =
          0.23 * settle(t, SWING.release - 0.048, SWING.release + 0.036);
        loader.position.copy(drum.position);
        loader.position.z += 0.0015 + (seated ? 0.07 * exit : travel);
        approach(loader.position, seated ? settle(exit, 0.33, 1) : away);
      }
      for (let i = 0; i < CHAMBERS; i++) {
        const round = rounds[i];
        const index = (i - head + CHAMBERS) % CHAMBERS;
        const fired = index >= CHAMBERS - spent;
        const inserting =
          !seated && (loading || (phase === "single" && index === ammo));
        round.visible = index < ammo || fired || inserting;
        if (!round.visible) continue;
        round.geometry = fired ? kestrel.Case : kestrel.Round;
        const angle = i * step - drum.rotation.z;
        round.position
          .set(
            pitchRadius * Math.sin(angle),
            pitchRadius * Math.cos(angle),
            0.0015,
          )
          .add(drum.position);
        if (fired && phase === "open")
          round.position.z += lift * (1 - settle(SWING.eject - t, 0, 0.089));
        if (inserting) {
          round.position.z += travel;
          approach(round.position, away);
        }
      }
    },
  };
}
