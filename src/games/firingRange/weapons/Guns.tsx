import { ownerAge } from "@/engine/networking/motion";
import { CLIP_RELOAD, OPEN_SECONDS } from "@/gameplay/equipment/boltAction";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CoefficientCombineRule,
  CuboidCollider,
  RigidBody,
} from "@react-three/rapier";
import { Mesh, Vector3, type Texture } from "three";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT, GUNS } from "@/gameplay/equipment/equipment";
import {
  BALL_COLLISION_GROUPS,
  HELD_BALL_COLLISION_GROUPS,
} from "@/constants/physics";
import { impactTags } from "@/gameplay/impacts/impactSurface";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import { prewarmImpact } from "@/gameplay/impacts/prewarmImpact";
import { createMuzzleLights, muzzleFlash } from "./muzzleFlash";
import { gunModel, slideTravel, hammerAngle, hammerPivot } from "./gunModels";
import { automaticRig } from "./automaticRig";
import { useDragonFinish } from "./dragonFinish";
import { drahovRig } from "./drahov";
import { drahovFinish } from "./drahovFinish";
import { useKestrelFinish } from "./kestrelFinish";
import { kestrelRig } from "./kestrel";
import { drahov, kestrel } from "@/assets/models/sceneModels";
import { ravenFinish } from "./ravenFinish";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";

function createParts(
  dragonFinish: ReturnType<typeof useDragonFinish>,
  kestrelFinish: ReturnType<typeof useKestrelFinish>,
) {
  return {
    ravenFinish: ravenFinish(),
    dragonFinish,
    kestrelFinish,
    drahovFinish: drahovFinish(),
    muzzleLights: createMuzzleLights(),
    falcon9: gunModel("falcon9"),
    dragon: gunModel("dragon"),
    cmp150: gunModel("cmp150"),
    kestrel: gunModel("kestrel"),
    b36: gunModel("b36"),
  };
}

function Gun({
  id,
  weapon,
  spawn,
  parts,
  environment,
}: {
  parts: ReturnType<typeof createParts>;
  environment?: Texture;
  id: number;
  weapon: WeaponId;
  spawn: [number, number, number];
}) {
  const {
    bodyRefs,
    registerBody,
    registerVisual,
    entityGameData,
    grabCandidateRef,
    outline,
    heldEntityRef,
    ownerIds,
    ownerVersions,
  } = useEquipment();
  const range = useRangeSession();
  const model = parts[weapon];
  const automatic = useMemo(() => {
    const kit = model.automatic;
    if (!kit) return;
    return automaticRig(
      kit.weapon === "dragon" ? { ...kit, ...parts.dragonFinish } : kit,
      environment,
    );
  }, [model, environment, parts.dragonFinish]);
  const boltRig = useMemo(
    () =>
      weapon === "b36" ? drahovRig(parts.drahovFinish, environment) : undefined,
    [weapon, parts.drahovFinish, environment],
  );
  const revolver = useMemo(
    () =>
      weapon === "kestrel"
        ? kestrelRig(parts.kestrelFinish, environment)
        : undefined,
    [weapon, parts.kestrelFinish, environment],
  );
  useLayoutEffect(
    () => () => revolver?.ejector.bind(range.ejectors),
    [range, revolver],
  );
  const rig = boltRig ?? automatic ?? revolver;
  useEffect(() => rig?.dispose, [rig]);
  const [position] = useState(() => new Vector3());
  const body = useRef<Mesh>(null);
  const slide = useRef<Mesh>(null);
  const hammer = useRef<Mesh>(null);
  const [flash] = useState(() => muzzleFlash(weapon));
  useEffect(() => () => flash.mesh.material.dispose(), [flash]);
  // All five bursts share a program. Submit one clipped copy with the
  // scene's actual lights and render target before the first shot.
  useLayoutEffect(() => {
    if (id === GUNS[0].id)
      return prewarmImpact(parts.muzzleLights.lights[0], flash.mesh);
  }, [id, parts, flash]);
  useFrame(({ camera }) => {
    const local = heldEntityRef.current === id;
    const preview = range.previewGun;
    const state =
      local &&
      preview?.id === id &&
      preview.ownerVersion === (ownerVersions.current.get(id) ?? 0) &&
      preview.reset === range.resetWeapon
        ? preview.state
        : undefined;
    // A reset or re-grab may invalidate the preview between fixed steps.
    // Wait for the next hand pose instead of replaying the old owner's cues.
    const data = local ? undefined : entityGameData.current.get(id);
    const owner = data && ownerIds.current.get(id);
    const offset =
      owner !== undefined && owner !== range.myId
        ? (range.world?.offsetMs(owner) ?? 0)
        : 0;
    const now = local ? range.previewTime : range.now();
    const shot =
      state?.lastShot ??
      (typeof data?.lastFire === "number" ? data.lastFire : -Infinity);
    const age = local ? now - shot : ownerAge(now, shot, offset);
    const intensity = flash.update(shot, age, local);
    if (intensity > 0)
      parts.muzzleLights.emit(flash, intensity, camera.position, local);
    if (body.current) {
      const mesh = body.current;
      const distance = mesh
        .getWorldPosition(position)
        .distanceToSquared(camera.position);
      const near = local || distance < (mesh.geometry === model.body ? 49 : 36);
      mesh.geometry = near ? model.body : model.distant;
      if (slide.current) slide.current.visible = near;
      if (hammer.current) hammer.current.visible = near;
    }
    if (slide.current && hammer.current) {
      const travel = slideTravel(age);
      slide.current.position.z = travel;
      hammer.current.rotation.x = hammerAngle(travel);
    }
    const held =
      local ||
      bodyRefs.current[id]?.collider(0).collisionGroups() ===
        HELD_BALL_COLLISION_GROUPS;
    if (revolver) {
      revolver.ejector.bind(
        range.ejectors,
        local ? range.myId : held ? owner : undefined,
      );
      revolver.update(
        camera.position,
        local,
        held,
        age,
        now,
        data,
        state,
        offset,
      );
    } else if (boltRig) {
      const phase = state?.bolt?.phase ?? data?.boltPhase;
      const boltAge = state?.bolt
        ? now - state.bolt.since
        : ownerAge(now, data?.boltAt, offset);
      const ammo =
        state?.ammo ??
        (typeof data?.ammo === "number" ? data.ammo : WEAPONS[weapon].magazine);
      const stale =
        phase !== "open" &&
        boltAge > (phase === "clip" ? CLIP_RELOAD.ready : OPEN_SECONDS) + 0.25;
      boltRig.update(
        camera.position,
        local,
        age,
        stale ? (ammo ? "ready" : "open") : phase,
        stale ? 0 : boltAge,
        held,
        ammo,
      );
    } else if (automatic) {
      // A drop keeps the ammunition record, but cancels the reload pose.
      const duration = WEAPONS[weapon].reloadSeconds;
      const elapsed = state
        ? state.reloadUntil
          ? duration - (state.reloadUntil - now)
          : -1
        : ownerAge(now, data?.reloadAt, offset);
      const reloading = held && elapsed >= 0 && elapsed < duration;
      automatic.update(
        camera.position,
        local,
        age,
        reloading ? elapsed : -1,
        data?.mine === true ? now : undefined,
      );
    }
    if (grabCandidateRef.current === id && heldEntityRef.current < 0) {
      if (rig) {
        for (const part of rig.pieces) if (part.visible) outline.addMesh(part);
        return;
      }
      outline.addMesh(body.current);
      if (slide.current?.visible) outline.addMesh(slide.current);
      if (hammer.current?.visible) outline.addMesh(hammer.current);
    }
  });
  return (
    <RigidBody
      ref={(body) => {
        registerBody(id, body);
      }}
      position={spawn}
      quaternion={EQUIPMENT[id].rackRotation}
      type="kinematicPosition"
      colliders={false}
      ccd
      angularDamping={2.5}
      userData={impactTags.gun}
    >
      {/* Keep the court's basketball rebound out of gun impacts. */}
      <CuboidCollider
        position={model.center}
        args={model.halfSize}
        mass={WEAPONS[weapon].massKg}
        friction={1}
        frictionCombineRule={CoefficientCombineRule.Max}
        restitution={0}
        restitutionCombineRule={CoefficientCombineRule.Min}
        collisionGroups={BALL_COLLISION_GROUPS}
      />
      <group
        ref={(group) => {
          registerVisual(id, group);
          if (group) flash.shadow.attach(group);
        }}
      >
        {rig ? (
          <primitive object={rig.group} />
        ) : (
          <mesh ref={body} geometry={model.body} castShadow>
            <meshStandardMaterial
              vertexColors
              emissiveIntensity={0}
              envMap={environment}
              metalness={1}
              metalnessMap={parts.ravenFinish}
              roughnessMap={parts.ravenFinish}
              bumpMap={parts.ravenFinish}
              aoMap={parts.ravenFinish}
              bumpScale={0.46}
            />
          </mesh>
        )}
        {model.slide && (
          <mesh
            name={`raven-slide-${id}`}
            ref={slide}
            geometry={model.slide}
            castShadow
          >
            <meshStandardMaterial
              vertexColors
              roughnessMap={parts.ravenFinish}
              metalnessMap={parts.ravenFinish}
              bumpMap={parts.ravenFinish}
              bumpScale={0.08}
              metalness={0.96}
              envMap={environment}
              envMapIntensity={1.1}
            />
          </mesh>
        )}
        {model.hammer && (
          <mesh
            name={`raven-hammer-${id}`}
            ref={hammer}
            geometry={model.hammer}
            position={hammerPivot}
            castShadow
          >
            <meshStandardMaterial
              vertexColors
              roughnessMap={parts.ravenFinish}
              metalnessMap={parts.ravenFinish}
              metalness={1}
              envMap={environment}
            />
          </mesh>
        )}
        <primitive object={flash.mesh} />
      </group>
    </RigidBody>
  );
}
export function Guns({ environment }: { environment?: Texture }) {
  const dragonFinish = useDragonFinish();
  const kestrelFinish = useKestrelFinish();
  const [parts] = useState(() => createParts(dragonFinish, kestrelFinish));
  // Clear last frame's contributions before the individual gun callbacks.
  useFrame(parts.muzzleLights.reset, -1);
  useEffect(
    () => () => {
      parts.ravenFinish.dispose();
      parts.drahovFinish.dispose();
      for (const geometry of Object.values(kestrel)) geometry.dispose();
      for (const geometry of Object.values(drahov)) geometry.dispose();
      for (const model of [parts.falcon9, parts.dragon, parts.cmp150]) {
        if (model.automatic?.weapon === "cmp150")
          model.automatic.finish.dispose();
        model.automatic?.magazine.dispose();
        model.automatic?.bolt.dispose();
        model.automatic?.trigger.dispose();
        model.body.dispose();
        model.distant.dispose();
        model.slide?.dispose();
        model.hammer?.dispose();
      }
    },
    [parts],
  );
  return (
    <>
      {parts.muzzleLights.lights.map((light) => (
        <primitive key={light.uuid} object={light} />
      ))}
      {GUNS.map((g) => (
        <Gun
          parts={parts}
          environment={environment}
          key={g.id}
          id={g.id}
          weapon={g.variant!}
          spawn={g.spawn}
        />
      ))}
    </>
  );
}
