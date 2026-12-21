import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { useEquipment } from "./EquipmentContext";

/** Pickups and explicit returns must supersede in-flight motion from the old owner. */
export function useClaimEquipment() {
  const { myId, remoteEntityStates } = useGameSync();
  const { ownerIds, ownedEntityIds, ownerVersions } = useEquipment();
  return (id: number) => {
    ownerIds.current.set(id, myId);
    ownedEntityIds.current.add(id);
    ownerVersions.current.set(
      id,
      Math.max(
        remoteEntityStates.current.get(id)?.ownerVersion ?? 0,
        ownerVersions.current.get(id) ?? 0,
      ) + 1,
    );
  };
}
