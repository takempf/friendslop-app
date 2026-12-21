import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CoefficientCombineRule,
  CuboidCollider,
  RigidBody,
} from "@react-three/rapier";
import { Mesh, MeshStandardMaterial, Vector3, type Texture } from "three";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT, GUNS } from "@/gameplay/equipment/equipment";
import {
  BALL_COLLISION_GROUPS,
  HELD_BALL_COLLISION_GROUPS,
} from "@/constants/physics";
import { impactTags } from "@/gameplay/impacts/impactSurface";
import { WEAPONS, type WeaponId } from "@/gameplay/equipment/weapons";
import { createMuzzleLights, muzzleFlash } from "./muzzleFlash";
import { gunModel, slideTravel, hammerAngle, hammerPivot } from "./gunModels";
import { cmpRig } from "./cmp";
import { finishMap } from "./weaponMesh";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";

function createParts() {
  return {
    finish: finishMap(),
    muzzleLights: createMuzzleLights(),
    falcon9: gunModel("falcon9"),
    dragon: gunModel("dragon"),
    cmp150: gunModel("cmp150"),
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
  } = useEquipment();
  const range = useRangeSession();
  const model = parts[weapon];
  const rig = useMemo(
    () => model.machinePistol && cmpRig(model.machinePistol, environment),
    [model, environment],
  );
  useEffect(() => rig?.dispose, [rig]);
  const [position] = useState(() => new Vector3());
  const body = useRef<Mesh>(null);
  const slide = useRef<Mesh>(null);
  const hammer = useRef<Mesh>(null);
  const [flash] = useState(() => muzzleFlash(weapon));
  useEffect(() => () => flash.mesh.material.dispose(), [flash]);
  const metal = useRef<MeshStandardMaterial>(null);
  useFrame(({ camera }) => {
    const now = range.now();
    const data = entityGameData.current.get(id);
    const owner = ownerIds.current.get(id);
    const correction =
      owner !== undefined && owner !== range.myId
        ? (range.world?.offsetMs(owner) ?? 0) / 1000
        : 0;
    const shot = typeof data?.lastFire === "number" ? data.lastFire : -Infinity;
    const age = now - shot - correction;
    const intensity = flash.update(shot, age);
    if (intensity > 0)
      parts.muzzleLights.emit(
        flash.mesh,
        intensity,
        camera.position,
        heldEntityRef.current === id,
      );
    if (body.current && model.distant) {
      const mesh = body.current;
      const distance = mesh
        .getWorldPosition(position)
        .distanceToSquared(camera.position);
      const near =
        heldEntityRef.current === id ||
        distance < (mesh.geometry === model.body ? 49 : 36);
      mesh.geometry = near ? model.body : model.distant;
      if (slide.current) slide.current.visible = near;
      if (hammer.current) hammer.current.visible = near;
    }
    if (slide.current && hammer.current) {
      const travel = slideTravel(age);
      slide.current.position.z = travel;
      hammer.current.rotation.x = hammerAngle(travel);
    }
    if (rig) {
      const local = heldEntityRef.current === id;
      // A drop keeps the ammunition record, but cancels the reload pose.
      const started = data?.reloadAt;
      const reloading =
        typeof started === "number" &&
        Number.isFinite(started) &&
        (local ||
          bodyRefs.current[id]?.collider(0).collisionGroups() ===
            HELD_BALL_COLLISION_GROUPS);
      rig.update(
        camera.position,
        local,
        age,
        reloading ? now - started - correction : -1,
      );
    }
    if (metal.current)
      metal.current.emissiveIntensity =
        data?.mine === true ? 0.45 + 0.35 * Math.sin(14 * now) : 0;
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
        }}
      >
        {rig ? (
          <primitive object={rig.group} />
        ) : (
          <mesh ref={body} geometry={model.body} castShadow>
            <meshStandardMaterial
              ref={metal}
              vertexColors
              emissive={0xff4618}
              emissiveIntensity={0}
              envMap={environment}
              metalness={1}
              metalnessMap={parts.finish}
              roughnessMap={parts.finish}
              bumpMap={parts.finish}
              bumpScale={model.slide ? 0.24 : 0.035}
            />
          </mesh>
        )}
        {model.slide && (
          <mesh
            name={`falcon-slide-${id}`}
            ref={slide}
            geometry={model.slide}
            castShadow
          >
            <meshStandardMaterial
              vertexColors
              roughnessMap={parts.finish}
              metalnessMap={parts.finish}
              bumpMap={parts.finish}
              bumpScale={0.18}
              metalness={0.96}
              envMap={environment}
              envMapIntensity={1.1}
            />
          </mesh>
        )}
        {model.hammer && (
          <mesh
            name={`falcon-hammer-${id}`}
            ref={hammer}
            geometry={model.hammer}
            position={hammerPivot}
            castShadow
          >
            <meshStandardMaterial
              vertexColors
              roughnessMap={parts.finish}
              metalnessMap={parts.finish}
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
  const [parts] = useState(createParts);
  // Clear last frame's contributions before the individual gun callbacks.
  useFrame(parts.muzzleLights.reset, -1);
  useEffect(
    () => () => {
      parts.finish.dispose();
      const cmp = parts.cmp150.machinePistol!;
      cmp.finish.dispose();
      cmp.magazine.dispose();
      cmp.bolt.dispose();
      cmp.trigger.dispose();
      cmp.distant.dispose();
      for (const model of [parts.falcon9, parts.dragon, parts.cmp150]) {
        model.body.dispose();
        model.distant?.dispose();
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
