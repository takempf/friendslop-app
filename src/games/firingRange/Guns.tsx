import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CoefficientCombineRule,
  CuboidCollider,
  RigidBody,
} from "@react-three/rapier";
import { Mesh, MeshStandardMaterial, type Texture } from "three";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { EQUIPMENT, GUNS } from "@/gameplay/equipment";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { impactTags } from "@/level/impactSurface";
import { WEAPONS, type WeaponId } from "./weapons";
import { muzzleFlash } from "./muzzleFlash";
import { gunModel, slideTravel, hammerAngle } from "./gunModels";
import { hammerPivot } from "./falcon";
import { finishMap } from "./weaponMesh";
import { useRangeSession } from "./FiringRangeProvider";

function createParts() {
  return {
    finish: finishMap(),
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
    registerBody,
    registerVisual,
    entityGameData,
    grabCandidateRef,
    ownerIds,
  } = useEquipment();
  const range = useRangeSession();
  const model = parts[weapon];
  const slide = useRef<Mesh>(null);
  const hammer = useRef<Mesh>(null);
  const [flash] = useState(() => muzzleFlash(weapon));
  useEffect(() => () => flash.mesh.material.dispose(), [flash]);
  const metal = useRef<MeshStandardMaterial>(null);
  useFrame(() => {
    const now = range.now();
    const data = entityGameData.current.get(id);
    const owner = ownerIds.current.get(id);
    const correction =
      owner !== undefined && owner !== range.myId
        ? (range.world?.offsetMs(owner) ?? 0) / 1000
        : 0;
    const shot = typeof data?.lastFire === "number" ? data.lastFire : -Infinity;
    const age = now - shot - correction;
    flash.update(shot, age);
    if (slide.current && hammer.current) {
      const travel = slideTravel(age);
      slide.current.position.z = travel;
      hammer.current.rotation.x = hammerAngle(travel);
    }
    if (metal.current) {
      const armed = data?.mine === true;
      metal.current.emissive.setHex(armed ? 0xff4618 : 0x39caff);
      metal.current.emissiveIntensity = armed
        ? 0.45 + 0.35 * Math.sin(14 * now)
        : grabCandidateRef.current === id
          ? 0.25
          : 0;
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
        <mesh geometry={model.body} castShadow>
          <meshStandardMaterial
            ref={metal}
            onBeforeCompile={flash.illuminate}
            vertexColors
            envMap={environment}
            metalness={1}
            metalnessMap={parts.finish}
            roughnessMap={parts.finish}
            bumpMap={parts.finish}
            bumpScale={model.slide ? 0.24 : 0.035}
          />
        </mesh>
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
              onBeforeCompile={flash.illuminate}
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
  useEffect(
    () => () => {
      parts.finish.dispose();
      for (const model of [parts.falcon9, parts.dragon, parts.cmp150]) {
        model.body.dispose();
        model.slide?.dispose();
        model.hammer?.dispose();
      }
    },
    [parts],
  );
  return (
    <>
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
