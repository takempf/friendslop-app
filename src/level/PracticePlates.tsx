import { useFrame } from "@react-three/fiber";
import { CylinderCollider, useRapier } from "@react-three/rapier";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { InstancedMesh, Matrix4 } from "three";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import type { Box } from "./layout";
import { audioManager } from "@/audio/AudioManager";
import { usePhysicsAnimation } from "@/gameplay/usePhysicsAnimation";
import { useGameSync } from "@/sync/GameSyncProvider";
import { CHIP_LIMIT, Debris } from "./debris";
import { plateInk } from "./markings";
import {
  breakPlate,
  fractureAge,
  plates,
  PLATE_SCOPE,
  PLATE_SIZE,
  REPAIR_SECONDS,
  type Fracture,
} from "./plates";

const transforms = plates.map(({ face: [x, y, z] }) =>
  new Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z + 0.032),
);

// Rapier reports contact forces per fixed step, including short contacts
// which may already have separated before a low frame rate display refresh.
export function PlateMount({
  id,
  center,
  size: [diameter, , depth],
  restitution,
}: Box & { id: number; restitution: number }) {
  const { sync, myId } = useGameSync();
  const { bodyRefs, ownedEntityIds } = useEquipment();
  return (
    <CylinderCollider
      position={center}
      rotation={[Math.PI / 2, 0, 0]}
      args={[depth / 2, diameter / 2]}
      restitution={restitution}
      onContactForce={({ other, totalForceMagnitude }) => {
        const body = other.rigidBody;
        if (!sync || !body?.isDynamic()) return;
        const entity = bodyRefs.current.indexOf(body);
        if (
          !ownedEntityIds.current.has(entity) ||
          EQUIPMENT[entity]?.kind !== "basketball"
        )
          return;
        if (totalForceMagnitude * PHYSICS_STEP > body.mass() * 5)
          breakPlate(sync.world, id, myId, Date.now() / 1000);
      }}
    />
  );
}

export function PracticePlates() {
  const { sync } = useGameSync();
  const { rapier, world } = useRapier();
  const [debris] = useState(() => new Debris());
  const [ink] = useState(plateInk);
  const skins = useRef<InstancedMesh>(null);
  const chips = useRef<InstancedMesh>(null);
  const records = useRef(new Map<number, Fracture>());
  const broken = useRef(-1);
  const shared = sync?.world;
  useEffect(() => {
    const refresh = () => {
      records.current = shared?.records<Fracture>(PLATE_SCOPE) ?? new Map();
    };
    refresh();
    broken.current = -1;
    return shared?.subscribe(refresh, PLATE_SCOPE);
  }, [shared]);

  useLayoutEffect(
    () => () => {
      debris.dispose(world);
      ink.dispose();
    },
    [debris, ink, world],
  );

  useFrame(() => {
    const mesh = skins.current;
    if (!mesh) return;
    const now = Date.now() / 1000;
    let mask = 0;
    if (shared)
      for (const plate of plates) {
        const age = fractureAge(shared, records.current.get(plate.id), now);
        if (age >= REPAIR_SECONDS) continue;
        const bit = 1 << plate.id;
        mask |= bit;
        if (age < 0.5 && !(broken.current & bit)) {
          debris.burst(rapier, world, plate);
          audioManager.playCeramicSound(plate.face);
        }
      }
    if (broken.current === mask) return;
    broken.current = mask;
    let count = 0;
    for (const [i, plate] of plates.entries())
      if (!(mask & (1 << plate.id))) mesh.setMatrixAt(count++, transforms[i]);
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  });
  usePhysicsAnimation(
    (dt) => debris.step(dt, world),
    (alpha) => {
      if (chips.current) debris.draw(chips.current, alpha);
    },
  );

  return (
    <>
      <instancedMesh
        ref={skins}
        args={[undefined, undefined, plates.length]}
        frustumCulled={false}
        receiveShadow
      >
        <cylinderGeometry args={[PLATE_SIZE / 2, PLATE_SIZE / 2, 0.036, 48]} />
        <meshStandardMaterial
          map={ink}
          roughness={0.23}
          emissiveMap={ink}
          emissive="#606060"
        />
      </instancedMesh>
      <instancedMesh
        ref={chips}
        args={[undefined, undefined, CHIP_LIMIT]}
        frustumCulled={false}
      >
        <boxGeometry />
        <meshStandardMaterial roughness={0.41} />
      </instancedMesh>
    </>
  );
}
