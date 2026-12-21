import { useFrame } from "@react-three/fiber";
import { CylinderCollider } from "@react-three/rapier";
import { useEffect, useRef } from "react";
import { InstancedMesh, Matrix4, Vector3 } from "three";
import { propData } from "@/gameplay/props/propBodies";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import type { Box } from "./layout";
import { audioManager } from "@/engine/audio/AudioManager";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { useCeramic } from "@/gameplay/impacts/debris";
import { plateInk } from "./materials/markings";
import { impactRef } from "@/gameplay/impacts/impactSurface";
import {
  breakPlate,
  fractureAge,
  plates,
  PLATE_SCOPE,
  PLATE_SIZE,
  REPAIR_SECONDS,
  type Fracture,
} from "./plates";

const front = 0.03;
const transforms = plates.map(({ face: [x, y, z] }) =>
  new Matrix4().makeTranslation(x, y, z + front),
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
      ref={impactRef("steel")}
      position={center}
      rotation={[Math.PI / 2, 0, 0]}
      args={[depth / 2, diameter / 2]}
      restitution={restitution}
      onContactForce={({ other, totalForceMagnitude }) => {
        const body = other.rigidBody;
        if (!sync || !body?.isDynamic()) return;
        const entity = bodyRefs.current.indexOf(body);
        const localBall =
          ownedEntityIds.current.has(entity) &&
          EQUIPMENT[entity]?.kind === "basketball";
        if (!localBall && propData(body)?.thrower !== myId) return;
        if (totalForceMagnitude * PHYSICS_STEP > body.mass() * 5) {
          const p = body.translation();
          breakPlate(sync.world, id, myId, Date.now() / 1000, {
            x: p.x - center[0],
            y: p.y - center[1],
          });
        }
      }}
    />
  );
}

export function PracticePlates() {
  const { sync } = useGameSync();
  const ceramic = useCeramic(PLATE_SIZE / 2, 0.012, plateInk);
  const skins = useRef<InstancedMesh>(null);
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

  useFrame(() => {
    const mesh = skins.current;
    if (!mesh) return;
    const now = Date.now() / 1000;
    let mask = 0;
    if (shared)
      for (const plate of plates) {
        const hit = records.current.get(plate.id);
        const age = fractureAge(shared, hit, now);
        if (age >= REPAIR_SECONDS) continue;
        const bit = 1 << plate.id;
        mask |= bit;
        if (age < 0.5 && !(broken.current & bit)) {
          const point = new Vector3(...plate.face);
          point.z += front;
          ceramic.strike({ point, contact: hit?.contact, backed: true });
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
  }, -0.55);

  return (
    <>
      <instancedMesh
        ref={skins}
        args={[ceramic.face, ceramic.material, plates.length]}
        frustumCulled={false}
        receiveShadow
      />
      <primitive name="practice:chips" object={ceramic.group} />
    </>
  );
}
