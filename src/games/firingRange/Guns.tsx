import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CoefficientCombineRule,
  CuboidCollider,
  RigidBody,
} from "@react-three/rapier";
import { Group, Mesh, MeshStandardMaterial, type Texture } from "three";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { GUNS } from "@/gameplay/equipment";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { impactTags } from "@/level/impactSurface";
import { WEAPONS, type WeaponId } from "./weapons";
import { gunModel, boreY, slideTravel, hammerAngle } from "./gunModels";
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
  const flash = useRef<Group>(null);
  const metal = useRef<MeshStandardMaterial>(null);
  useFrame(() => {
    const now = range.now();
    const data = entityGameData.current.get(id);
    const owner = ownerIds.current.get(id);
    const correction =
      owner !== undefined && owner !== range.myId
        ? (range.world?.offsetMs(owner) ?? 0) / 1000
        : 0;
    const age =
      typeof data?.lastFire === "number"
        ? now - data.lastFire - correction
        : Infinity;
    if (flash.current) flash.current.visible = age >= 0 && age < 0.042;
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
        <group
          ref={flash}
          visible={false}
          position={[0, boreY, WEAPONS[weapon].muzzleZ]}
        >
          <mesh position-z={-0.055} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.034, 0.11, 7]} />
            <meshBasicMaterial color="#fff1a0" />
          </mesh>
        </group>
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
