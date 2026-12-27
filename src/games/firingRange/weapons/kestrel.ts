import { Box3, Group, MathUtils, Mesh, Vector3, type Texture } from "three";
import { ownerAge } from "@/engine/networking/motion";
import type { WeaponState } from "@/gameplay/equipment/weapons";
import { settle, tap } from "@/gameplay/equipment/poseMotion";
import { type kestrelFinish, kestrelMaterial } from "./kestrelFinish";
import { kestrel } from "@/assets/models/sceneModels";
import {
  CHAMBERS,
  SWING as S,
  brakeTime,
  phaseSeconds,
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
export const exitSpeed = 0.84;
export const axialTime = 0.018;

export interface Ejector {
  bind(registry: Map<number, Ejector>, owner?: number): void;
  group: Group;
  owner?: number;
  age: number;
  loader: Mesh;
  rounds: Mesh[];
}

// Free cases can come back through the gun during a fast turn. Pad the
// gun's swept envelopes by the case's bounding sphere.
const padding = Math.hypot(caseHalfLength, 0.00653) + 0.0004;
// The moving ammunition uses a tip-to-tip capsule including both
// rounded ends. Allow it to present either end during tumble.
const toolPadding = caseHalfLength + 0.00653 + 0.0004;
const frameSweep = new Box3(
  new Vector3(-0.022, -0.064, -0.198),
  new Vector3(0.022, 0.043, 0.081),
).expandByScalar(padding);
// The barrel does not extend down to the butt. An envelope that fills
// this corner kicks falling brass sideways through empty space.
const gripSweep = new Box3(
  new Vector3(-0.022, -0.124, 0),
  new Vector3(0.022, -0.064, 0.081),
).expandByScalar(padding);
const craneSweep = new Box3(
  new Vector3(-0.067, -0.049, -0.1),
  new Vector3(0.025, 0.03, 0.002),
).expandByScalar(padding);
const relative = new Vector3();

// Push off the near side of the incoming tool. Forcing every contact
// to the far side teleports a grazing case across the entire loader.
function clearTool(p: Vector3, tool: Vector3, r: number, end: number) {
  relative.subVectors(p, tool);
  relative.z -= MathUtils.clamp(relative.z, -0.041, end);
  const d = relative.lengthSq();
  if (d >= r * r) return;
  if (d < 1e-12) p.x -= r;
  else p.addScaledVector(relative, r / Math.sqrt(d) - 1);
}

export function clearGun(p: Vector3, guide: Ejector) {
  const { group, loader, rounds } = guide;
  group.worldToLocal(p);
  if (loader.visible) clearTool(p, loader.position, 0.022 + toolPadding, 0.029);
  // Include the rounds during withdrawal too. A partial load has no tool.
  for (const round of rounds)
    if (round.visible) clearTool(p, round.position, 0.00653 + toolPadding, 0);
  if (frameSweep.containsPoint(p) || gripSweep.containsPoint(p))
    p.x = frameSweep.min.x;
  if (craneSweep.containsPoint(p)) p.x = craneSweep.min.x;
  p.applyMatrix4(group.matrixWorld);
}

// The wrist starts the roll first. Inertia keeps the drum out until
// the frame catches up, then the latch arrests it at nonzero speed.
function closingSwing(t: number) {
  const u = MathUtils.clamp((S.latch - t) / (S.latch - S.swingIn), 0, 1);
  return u * (1 + u * (1 - u));
}

// Bring successive empties to the same loading port. This offset belongs
// only to the rig and unwinds before the crane starts to close.
function loadingIndex(ammo: number) {
  return ammo > 0 && ammo < CHAMBERS ? ammo - 4 : 0;
}

// A single turn through six timed detents. Share the tangent across each
// click so the ratchet slows without pausing between chambers.
function spinSteps(t: number) {
  if (t <= S.flick) return 0;
  let a: number = S.flick,
    slope = 0;
  for (let i = 0; i < CHAMBERS; i++) {
    const b = S.clicks[i];
    const next = i === CHAMBERS - 1 ? 0 : 2 / (S.clicks[i + 1] - a);
    if (t < b) {
      const u = (t - a) / (b - a);
      return (
        i +
        u * u * (3 - 2 * u) +
        (b - a) * u * (1 - u) * ((1 - u) * slope - u * next)
      );
    }
    slope = next;
    a = b;
  }
  return 0; // The last detent is exactly the original orientation.
}

function drumCenter(out: Vector3, angle: number) {
  return out.set(0.012, 0.0306, 0.0435).applyAxisAngle(axis, angle).add(hinge);
}

// Position of a spent case's centre just as its mouth clears the cylinder.
// Slot -1 is the most recent shot, irrespective of the current index.
export function ejectionOrigin(slot: number, radial: Vector3) {
  const angle = slot * step - swing;
  radial.set(Math.sin(angle), Math.cos(angle), 0);
  const center = drumCenter(new Vector3(), swing).addScaledVector(
    radial,
    pitchRadius,
  );
  center.z += 0.0015 + lift - caseHalfLength;
  return center;
}

// Come in wide and forward of the falling brass. Square up
// behind the drum before the axial push. The empty loader retraces the arc.
function approach(p: Vector3, away: number) {
  p.x -= 0.21 * away;
  p.y -= 0.265 * away + 0.1 * MathUtils.smoothstep(away, 0.55, 1);
  p.z -= 0.145 * MathUtils.smoothstep(away, 0.11, 0.6);
}

export function kestrelRig(
  finish: ReturnType<typeof kestrelFinish>,
  environment?: Texture,
) {
  const { material, locate } = kestrelMaterial(finish, environment);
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
  const ejector: Ejector = {
    group,
    age: Infinity,
    loader,
    rounds,
    bind(registry, owner) {
      if (owner === this.owner) return;
      if (this.owner !== undefined && registry.get(this.owner) === this)
        registry.delete(this.owner);
      this.owner = owner;
      if (owner !== undefined) registry.set(owner, this);
    },
  };
  return {
    ejector,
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
      locate(local ? camera : pos);
      body.geometry = near ? kestrel.Body : kestrel.Distant;
      for (let i = 1; i < pieces.length; i++) pieces[i].visible = near;
      ejector.age = Infinity;
      if (!near) return;
      const action = state?.revolver;
      const t = action
        ? now - action.since
        : ownerAge(now, data?.swingAt, offsetMs);
      const requested = action?.phase ?? data?.swingPhase;
      // A missing final packet must not strand a loader or an open crane.
      const phase =
        held &&
        typeof requested === "string" &&
        t <= phaseSeconds[requested as keyof typeof phaseSeconds] + 0.25
          ? requested
          : undefined;
      if (phase === "eject") ejector.age = t - S.eject;
      const seated = action?.seated ?? data?.seated === true;
      const open =
        phase === "open"
          ? MathUtils.smoothstep(t, S.swing, S.pop) -
            0.024 * tap(t, S.pop, S.rebound, S.open)
          : phase === "close"
            ? seated
              ? 0
              : closingSwing(t)
            : phase === "single" || phase === "loader" || phase === "eject"
              ? 1
              : 0;
      const ammo =
        state?.ammo ??
        (data?.ammo === undefined ? CHAMBERS : roundCount(data.ammo));
      // A remote spent-count packet can trail the timestamped cue.
      const spent =
        phase === "eject" && t >= S.eject
          ? 0
          : (action?.spent ?? roundCount(data?.spent, CHAMBERS - ammo));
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
      let detents = 0;
      if (phase === "open" && !spent)
        detents = loadingIndex(ammo) * MathUtils.smoothstep(t, S.pop, S.open);
      if (phase === "eject")
        detents =
          loadingIndex(ammo) *
          MathUtils.smoothstep(t, S.eject + axialTime, S.extraction);
      if (phase === "single") {
        detents = seated
          ? MathUtils.lerp(
              loadingIndex(ammo - 1),
              loadingIndex(ammo),
              MathUtils.smoothstep(t, S.index, S.detent),
            )
          : loadingIndex(ammo);
      }
      if (phase === "close" && !spent)
        detents =
          loadingIndex(ammo) * (1 - MathUtils.smoothstep(t, 0, S.swingIn));
      if (phase === "spin") detents = spinSteps(t);
      if (phase === "brake") {
        const start = action
          ? action.since - action.spinStart
          : ownerAge(now, data?.reloadAt, offsetMs) - t;
        if (start > S.flick + 1e-6 && start < S.spin)
          detents = spinSteps(brakeTime(start, t));
      }
      drum.rotation.z = crane.rotation.z + (head - cycle + detents) * step;
      extractor.rotation.copy(drum.rotation);
      extractor.position.copy(drum.position);
      // Only a full unload lifts the entire star. Partial reloads leave
      // the live rounds seated and draw just the spent cases.
      // Accelerate from rest and meet the free cases at the same axial
      // speed. The short star drives the rims, then the cases coast on.
      const duration = S.eject - S.punch;
      const u = MathUtils.clamp((t - S.punch) / duration, 0, 1);
      const draw =
        u * u * (lift * (3 - 2 * u) + exitSpeed * duration * (u - 1));
      if (phase === "eject" && !ammo) {
        extractor.position.z +=
          Math.min(0.012, draw) * (1 - settle(t, S.eject, S.spring));
      }
      const loading = phase === "loader";
      // Approach from the left, square up behind the mouths, then travel
      // axially. A delayed checkpoint cannot seat a round on its own.
      const away = 1 - settle(t, 0, loading ? S.aligned : S.line);
      const end = loading ? S.home : S.seat;
      const travel =
        0.045 * settle(end - t, 0, end - (loading ? S.drive : S.push));
      loader.visible = loading;
      if (loading) {
        const exit = settle(t, S.pull, S.clear);
        loader.rotation.z = 0.23 * settle(t, S.twist, S.release);
        loader.position.copy(drum.position);
        loader.position.z += 0.0015 + (seated ? 0.054 * exit : travel);
        approach(loader.position, seated ? settle(t, S.clear, S.loader) : away);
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
        round.rotation.z = detents * step;
        const angle = i * step - drum.rotation.z;
        round.position
          .set(
            pitchRadius * Math.sin(angle),
            pitchRadius * Math.cos(angle),
            0.0015,
          )
          .add(drum.position);
        if (fired && phase === "eject") round.position.z += draw;
        if (inserting) {
          round.position.z += travel;
          approach(round.position, away);
        }
      }
    },
  };
}
