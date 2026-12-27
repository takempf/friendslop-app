import { ownerAge } from "@/engine/networking/motion";
import { kestrel } from "@/assets/models/sceneModels";
import { roundCount } from "@/gameplay/equipment/revolver";
import { useRapier } from "@react-three/rapier";
import { brassGeometry, casingCapacity, Casings } from "./weapons/casings";
import { audioManager } from "@/engine/audio/AudioManager";
import { isImpactSurface, isStone } from "@/gameplay/impacts/impactSurface";
import { bumpSound } from "@/engine/audio/CollisionSounds";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { registerImpactDust } from "@/engine/rendering/impactDust";
import { InstancedMesh, Object3D, Vector3, type Texture } from "three";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { usePhysicsAnimation } from "@/engine/physics/usePhysicsAnimation";
import {
  IMPACT_SCOPE,
  RELOAD_SCOPE,
  SHOT_SCOPE,
} from "@/gameplay/impacts/events";
import { flightPosition, MAX_DISTANCE } from "./ballistics/ballistics";
import { isWeapon, WEAPONS } from "@/gameplay/equipment/weapons";
import { useRangeSession } from "./FiringRangeProvider";
import {
  ImpactParticles,
  impactSpray,
} from "@/gameplay/impacts/ImpactParticles";
import { StoneChunks } from "@/gameplay/impacts/StoneChunks";

// Retain overlapping volleys for the longer stone dust fade.
const capacity = 144;
const trailSeconds = 0.022;
const actionWindow = 0.3;
const shotProfiles = {
  falcon9: "pistol",
  dragon: "rifle",
  cmp150: "smg",
  b36: "heavy",
  kestrel: "revolver",
} as const;
type Effect = {
  local: boolean;
  start?: number;
  origin: Vector3;
  velocity: Vector3;
  stop: number;
  impact?: Vector3;
  spray?: ReturnType<typeof impactSpray>;
  pendingChunks?: boolean;
  impactAt?: number;
  explosion: boolean;
};
// The first frame after a hitch can be later than the entire impact effect.
// Start local feedback on that draw without extending the tracer past contact.
function impactAge(fx: Effect, now: number) {
  const start = fx.impact ? (fx.impactAt ??= now) : fx.stop;
  return now - start;
}

function point(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
  );
}

const head = new Vector3(),
  tail = new Vector3(),
  up = new Vector3(0, 1, 0);
const transform = new Object3D();

export function RangeEffects({ environment }: { environment?: Texture }) {
  const range = useRangeSession();
  const { world: physics, rapier } = useRapier();
  const casings = useMemo(
    () => new Casings(physics, rapier.Ray),
    [physics, rapier],
  );
  const { sync } = useGameSync();
  const effects = useRef(new Map<string, Effect>());
  const trails = useRef<InstancedMesh>(null);
  const rimmed = useRef<InstancedMesh>(null);
  const brass = useRef<InstancedMesh>(null);
  const shell = useMemo(() => brassGeometry(), []);
  useEffect(() => () => shell.dispose(), [shell]);
  const flashes = useRef<InstancedMesh>(null);
  const particles = useMemo(() => new ImpactParticles(capacity), []);
  const scene = useThree((state) => state.scene);
  useLayoutEffect(
    () => registerImpactDust(scene, particles),
    [scene, particles],
  );
  useEffect(() => () => particles.dispose(), [particles]);
  const chunks = useMemo(
    () => new StoneChunks(rapier, physics, environment),
    [rapier, physics, environment],
  );
  useLayoutEffect(() => {
    chunks.prewarm();
    particles.prewarm(chunks);
    return () => chunks.dispose();
  }, [chunks, particles]);
  usePhysicsAnimation(
    (dt) => chunks.step(dt),
    (alpha) => chunks.draw(alpha),
  );
  const cameraPosition = useThree((state) => state.camera.position);
  useEffect(() => {
    const world = sync?.world;
    if (!world) return;
    const active = effects.current;
    // Match by launch ID even if a very close impact arrives first.
    function effect(id: string, local: boolean) {
      const old = active.get(id);
      // Echoes and collisions with peer-supplied IDs cannot consume our cue.
      if (old?.local === local) return old;
      if (old && !local) return;
      if (old) active.delete(id);
      if (active.size >= capacity) active.delete(active.keys().next().value!);
      const item: Effect = {
        local,
        origin: new Vector3(),
        velocity: new Vector3(),
        stop: Infinity,
        explosion: false,
      };
      active.set(id, item);
      return item;
    }
    // Remote cues have already crossed into our epoch at the bus boundary.
    // Local cues always sound. Backdate motion to the actual firing tick.
    function cueAge(local: boolean, stamp: unknown) {
      return local ? 0 : ownerAge(range.now(), stamp);
    }
    const start = world.listen(
      SHOT_SCOPE,
      (
        {
          id,
          time: stamp,
          from,
          velocity,
          right,
          shooterVelocity,
          weapon,
          explosion,
        },
        local,
      ) => {
        const age = cueAge(local, stamp);
        if (
          typeof id !== "string" ||
          age > 0.5 ||
          !point(from) ||
          !isWeapon(weapon) ||
          (!explosion && !point(velocity))
        )
          return;
        const time = local ? range.emissionTime : range.effectTime() - age;
        const item = effect(id, local);
        if (!item || item.start !== undefined) return;
        item.start = time;
        item.origin.fromArray(from);
        item.explosion = explosion === true;
        if (item.explosion) {
          item.impact = item.origin;
          if (!local) item.impactAt = time;
          item.stop = time;
        } else if (point(velocity)) {
          item.velocity.fromArray(velocity);
          if (
            weapon !== "b36" &&
            weapon !== "kestrel" &&
            item.origin.distanceToSquared(cameraPosition) <= 400
          )
            casings.eject(
              id,
              time,
              weapon,
              item.origin,
              item.velocity,
              point(right) ? right : undefined,
              point(shooterVelocity) ? shooterVelocity : undefined,
            );
          item.stop = Math.min(
            item.stop,
            time + MAX_DISTANCE / WEAPONS[weapon].speed,
          );
        }
        // An explosion can originate anywhere downrange.
        const audibleDistance = item.explosion ? MAX_DISTANCE : 50;
        if (
          age <= 0.3 &&
          item.origin.distanceToSquared(cameraPosition) <= audibleDistance ** 2
        )
          audioManager.playWeaponSound(
            from,
            item.explosion ? "explosion" : shotProfiles[weapon],
          );
      },
    );
    const reload = world.listen(
      RELOAD_SCOPE,
      (
        {
          id,
          time: stamp,
          from,
          weapon,
          action,
          forward,
          right,
          shooterVelocity,
          spent,
        },
        local,
      ) => {
        const age = cueAge(local, stamp);
        if (
          age > actionWindow ||
          !point(from) ||
          !isWeapon(weapon) ||
          cameraPosition.distanceToSquared(head.fromArray(from)) >= 400
        )
          return;
        if (typeof id !== "string") return;
        const item = effect(id, local);
        if (!item || item.stop !== Infinity) return;
        const time = local ? range.emissionTime : range.effectTime() - age;
        item.stop = time + actionWindow;
        if (weapon !== "b36" && weapon !== "kestrel")
          return audioManager.playReload(from, weapon === "falcon9");
        if (action === "eject" && point(forward) && point(right)) {
          const count = weapon === "kestrel" ? roundCount(spent) : 1;
          if (!count) return;
          for (let i = 1; i <= count; i++)
            casings.eject(
              weapon === "kestrel" ? id + "-" + i : id,
              time,
              weapon,
              head,
              tail.fromArray(forward),
              right,
              point(shooterVelocity) ? shooterVelocity : undefined,
              -i,
            );
          audioManager.playReload(from, "eject");
        } else if (
          action === "single" ||
          action === "align" ||
          action === "clip" ||
          action === "reset" ||
          action === "shut"
        )
          audioManager.playReload(from, action);
      },
    );
    const stop = world.listen(
      IMPACT_SCOPE,
      (
        {
          id,
          time: stamp,
          to,
          kind,
          surface,
          weapon,
          incoming,
          worldNormal,
          normal,
          localPoint,
        },
        local,
      ) => {
        const age = cueAge(local, stamp);
        if (typeof id !== "string" || age > 0.5 || !point(to)) return;
        const item = effect(id, local);
        // Play once per confirmed impact, even when a frame spans several shots.
        if (!item || item.impact) return;
        const time = local ? range.emissionTime : range.effectTime() - age;
        const validSurface = surface === undefined || isImpactSurface(surface);
        if (kind === "target" || kind === "bullseye") {
          audioManager.playTargetHit(to, kind === "bullseye", local);
        } else if (
          validSurface &&
          cameraPosition.distanceToSquared(head.fromArray(to)) <=
            MAX_DISTANCE ** 2
        ) {
          const material = surface ?? "concrete";
          if (kind === "melee")
            audioManager.playBump(to, bumpSound(material, "gun"), 0.85, 1);
          else audioManager.playImpact(to, material, local);
        }
        item.stop = time;
        if (!local) item.impactAt = time;
        item.impact = new Vector3(...to);
        const outward = worldNormal ?? (localPoint ? undefined : normal);
        if (!kind && point(incoming) && point(outward) && validSurface) {
          const gun = isWeapon(weapon) ? weapon : undefined;
          item.spray = impactSpray(id, incoming, outward, surface, gun);
          item.pendingChunks = !!gun && isStone(surface ?? "concrete");
        }
      },
    );
    return () => {
      start();
      reload();
      stop();
      active.clear();
    };
  }, [sync, range, casings, cameraPosition]);

  useFrame(({ camera }) => {
    const streaks = trails.current,
      sparks = flashes.current;
    if (!streaks || !sparks) return;
    streaks.count = sparks.count = 0;
    particles.begin();
    const now = range.effectTime();
    casings.advance(
      now,
      (point, speed, pitch) => audioManager.playCasing(point, speed, pitch),
      brass.current ?? undefined,
      rimmed.current ?? undefined,
    );
    for (const [id, fx] of effects.current) {
      const age = impactAge(fx, now);
      const duration = fx.spray?.lifetime ?? (fx.explosion ? 0.45 : 0.105);
      if (age >= duration) {
        effects.current.delete(id);
        continue;
      }
      if (age >= 0 && fx.impact && fx.spray) {
        if (fx.pendingChunks) {
          chunks.strike(fx.impact, fx.spray);
          effects.current.set(id, { ...fx, pendingChunks: false });
        }
        particles.emit(fx.impact, age, fx.spray);
      } else if (age >= 0 && fx.impact) {
        transform.position.copy(fx.impact);
        transform.scale.setScalar(
          (fx.explosion ? 2 : 0.085) * (1 - age / duration),
        );
        transform.updateMatrix();
        sparks.setMatrixAt(sparks.count++, transform.matrix);
      }
      if (
        fx.start === undefined ||
        fx.explosion ||
        now <= fx.start ||
        now >= fx.stop + trailSeconds
      )
        continue;
      flightPosition(
        fx.origin,
        fx.velocity,
        Math.min(now, fx.stop) - fx.start,
        head,
      );
      if (now >= fx.stop && fx.impact) head.copy(fx.impact);
      flightPosition(
        fx.origin,
        fx.velocity,
        Math.max(0, now - fx.start - trailSeconds),
        tail,
      );
      transform.position.lerpVectors(tail, head, 0.5);
      const length = head.distanceTo(tail);
      if (!length || fx.stop <= fx.start) continue;
      const radius = 0.004 + camera.position.distanceTo(head) * 0.0015;
      transform.scale.set(radius, length, radius);
      transform.quaternion.setFromUnitVectors(up, head.sub(tail).normalize());
      transform.updateMatrix();
      streaks.setMatrixAt(streaks.count++, transform.matrix);
    }
    particles.finish();
    if (streaks.count) streaks.instanceMatrix.needsUpdate = true;
    if (sparks.count) sparks.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <primitive object={particles} />
      <primitive object={chunks} />
      <instancedMesh
        name="range:rimmed"
        ref={rimmed}
        args={[kestrel.Case, undefined, casingCapacity]}
        frustumCulled={false}
      >
        <meshStandardMaterial
          vertexColors
          envMap={environment}
          metalness={0.89}
          roughness={0.31}
        />
      </instancedMesh>
      <instancedMesh
        name="range:brass"
        ref={brass}
        args={[shell, undefined, casingCapacity]}
        frustumCulled={false}
      >
        <meshStandardMaterial
          vertexColors
          envMap={environment}
          envMapIntensity={1.6}
          metalness={0.85}
          roughness={0.24}
        />
      </instancedMesh>
      <instancedMesh
        name="range:trails"
        ref={trails}
        args={[undefined, undefined, capacity]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[1, 0.1, 1, 6]} />
        <meshBasicMaterial color="#ffe699" toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        name="range:impacts"
        ref={flashes}
        args={[undefined, undefined, capacity]}
        frustumCulled={false}
      >
        <icosahedronGeometry args={[1, 1]} />
        <meshBasicMaterial
          color="#ffca73"
          transparent
          opacity={0.7}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
    </>
  );
}
