import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { Group, Mesh, MeshStandardMaterial } from "three";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { GUNS } from "@/gameplay/equipment";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import { WEAPONS, type WeaponId } from "./weapons";
import {
  glove,
  gunModel,
  gunEnvironment,
  boreY,
  slideTravel,
} from "./gunModels";
import { useRangeSession } from "./FiringRangeProvider";

function createParts() {
  return {
    environment: gunEnvironment(),
    grip: glove(),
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
}: {
  parts: ReturnType<typeof createParts>;
  id: number;
  weapon: WeaponId;
  spawn: [number, number, number];
}) {
  const {
    registerBody,
    registerVisual,
    heldEntityRef,
    entityGameData,
    grabCandidateRef,
    ownerIds,
  } = useEquipment();
  const range = useRangeSession();
  const model = parts[weapon];
  const slide = useRef<Mesh>(null);
  const flash = useRef<Group>(null);
  const metal = useRef<MeshStandardMaterial>(null);
  const hand = useRef<Group>(null);
  useFrame(() => {
    const now = Date.now() / 1000;
    if (hand.current) hand.current.visible = heldEntityRef.current === id;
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
    if (slide.current) slide.current.position.z = slideTravel(age);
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
      restitution={0.1}
      friction={1}
    >
      <CuboidCollider
        position={model.center}
        args={model.halfSize}
        mass={0.8}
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
            envMap={parts.environment}
            roughness={
              weapon === "falcon9" ? 0.77 : weapon === "cmp150" ? 0.32 : 0.44
            }
            metalness={weapon === "dragon" ? 0.46 : 0.08}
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
              roughness={0.145}
              metalness={0.96}
              envMap={parts.environment}
              envMapIntensity={1.4}
            />
          </mesh>
        )}
        <group ref={hand} visible={false}>
          <mesh geometry={parts.grip} castShadow>
            <meshStandardMaterial vertexColors roughness={0.76} />
          </mesh>
        </group>
        <group
          ref={flash}
          visible={false}
          position={[0, boreY, WEAPONS[weapon].muzzleZ - 0.05]}
        >
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.034, 0.11, 7]} />
            <meshBasicMaterial color="#fff1a0" />
          </mesh>
        </group>
      </group>
    </RigidBody>
  );
}
export function Guns() {
  const [parts] = useState(createParts);
  useEffect(
    () => () => {
      parts.environment.dispose();
      parts.grip.dispose();
      for (const model of [parts.falcon9, parts.dragon, parts.cmp150]) {
        model.body.dispose();
        model.slide?.dispose();
      }
    },
    [parts],
  );
  return (
    <>
      {GUNS.map((g) => (
        <Gun
          parts={parts}
          key={g.id}
          id={g.id}
          weapon={g.variant!}
          spawn={g.spawn}
        />
      ))}
    </>
  );
}
