import { useEffect, useState } from "react";
import {
  useRapier,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
} from "@react-three/rapier";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment";
import { useGameSync } from "@/sync/GameSyncProvider";
import { Simulation, type Module } from "./Simulation";

const items = Object.values(EQUIPMENT);
const zero = { x: 0, y: 0, z: 0 };
const upright = { ...zero, w: 1 };
export function SimulationBridge({ modules }: { modules: readonly Module[] }) {
  const [simulation] = useState(() => new Simulation());
  const { sync, myId } = useGameSync();
  const { rapier } = useRapier();
  const {
    bodyRefs,
    heldEntityRef,
    ownedEntityIds,
    entityGameData,
    ownerVersions,
    returnToSpawn,
  } = useEquipment();
  useEffect(() => {
    const dispose = modules.map((m) => simulation.install(m));
    for (const item of items)
      if (modules.some((m) => m.kind === item.kind))
        simulation.spawn(item.id, item.kind);
    return () => {
      dispose.forEach((stop) => stop());
      simulation.dispose();
    };
  }, [simulation, modules]);
  useBeforePhysicsStep(() => {
    for (const id of ownedEntityIds.current) {
      const e = simulation.get(id),
        body = bodyRefs.current[id];
      if (e && body) e.previous = body.translation();
    }
  });
  useAfterPhysicsStep(() => {
    if (!sync) return;
    for (const item of items) {
      const e = simulation.get(item.id);
      if (!e) continue;
      const body = bodyRefs.current[e.id];
      e.local = !!body && ownedEntityIds.current.has(e.id);
      if (!e.local || !body) continue;
      const version = ownerVersions.current.get(e.id) ?? 0;
      if (e.authority?.version !== version)
        e.authority = { ownerId: myId, version, sequence: 0 };
      e.held = heldEntityRef.current === e.id;
      e.dynamic = body.isDynamic();
      e.position = body.translation();
      e.data = entityGameData.current.get(e.id);
    }
    simulation.step(sync.world);
    for (const id of ownedEntityIds.current) {
      const e = simulation.get(id),
        body = bodyRefs.current[id];
      if (!e || !body) continue;
      if (e.data) entityGameData.current.set(id, e.data);
      else entityGameData.current.delete(id);
      if (!e.respawn) continue;
      e.respawn = false;
      const [x, y, z] = EQUIPMENT[id].spawn;
      body.setLinvel(zero, true);
      body.setAngvel(zero, true);
      body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
      body.setTranslation({ x, y, z }, true);
      body.setNextKinematicTranslation({ x, y, z });
      body.setRotation(upright, true);
      body.setNextKinematicRotation(upright);
      returnToSpawn(id);
    }
  });
  return null;
}
