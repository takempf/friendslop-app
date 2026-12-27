import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { transferGunData } from "./replication";
import { useEquipment } from "./EquipmentContext";

/** Pickups and explicit returns must supersede in-flight motion from the old owner. */
export function useClaimEquipment() {
  const { myId, sync, remoteEntityStates } = useGameSync();
  const { entityGameData, ownerIds, ownedEntityIds, ownerVersions } =
    useEquipment();
  return (id: number) => {
    const owner = ownerIds.current.get(id);
    const data = entityGameData.current.get(id);
    if (data?.ammo !== undefined && !data.mine) {
      const offset =
        owner !== undefined && owner !== myId ? sync?.world.offsetMs(owner) : 0;
      entityGameData.current.set(id, transferGunData(data, offset));
    }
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
