import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { Group, MeshStandardMaterial } from "three";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { GUNS } from "@/gameplay/equipment";
import { BALL_COLLISION_GROUPS } from "@/constants/physics";
import type { WeaponId } from "./weapons";
import { glove, gunBody } from "./models";

function Gun({
  id,
  weapon,
  spawn,
}: {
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
  } = useEquipment();
  const [geometry] = useState(() => gunBody(weapon));
  const flash = useRef<Group>(null);
  const metal = useRef<MeshStandardMaterial>(null);
  const [grip] = useState(glove);
  useEffect(
    () => () => {
      geometry.dispose();
      grip.dispose();
    },
    [geometry, grip],
  );
  const hand = useRef<Group>(null);
  useFrame(() => {
    const now = Date.now() / 1000;
    if (hand.current) hand.current.visible = heldEntityRef.current === id;
    const data = entityGameData.current.get(id);
    if (flash.current)
      flash.current.visible =
        typeof data?.lastFire === "number" && now - data.lastFire < 0.065;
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
      colliders={false}
      ccd
      restitution={0.1}
      friction={1}
    >
      <CuboidCollider
        position={[0, weapon === "dragon" ? -0.025 : -0.065, 0]}
        args={[
          0.055,
          weapon === "dragon" ? 0.19 : 0.15,
          weapon === "falcon9" ? 0.17 : weapon === "dragon" ? 0.44 : 0.3,
        ]}
        mass={0.8}
        collisionGroups={BALL_COLLISION_GROUPS}
      />
      <group
        ref={(group) => {
          registerVisual(id, group);
        }}
      >
        <mesh geometry={geometry} castShadow>
          <meshStandardMaterial
            ref={metal}
            vertexColors
            roughness={0.43}
            metalness={0.32}
          />
        </mesh>
        <group ref={hand} visible={false}>
          <mesh geometry={grip} castShadow>
            <meshStandardMaterial vertexColors roughness={0.76} />
          </mesh>
        </group>
        <group
          ref={flash}
          visible={false}
          position={[
            0,
            0.015,
            weapon === "dragon" ? -0.49 : weapon === "cmp150" ? -0.34 : -0.2,
          ]}
        >
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.075, 0.16, 5]} />
            <meshBasicMaterial color="#fff1a0" />
          </mesh>
        </group>
      </group>
    </RigidBody>
  );
}
export function Guns() {
  return (
    <>
      {GUNS.map((g) => (
        <Gun key={g.id} id={g.id} weapon={g.variant!} spawn={g.spawn} />
      ))}
    </>
  );
}
