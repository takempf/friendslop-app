import type { EntitySnapshot } from "@/engine/networking/IGameSync";

export type OwnedSnapshot = EntitySnapshot & { ownerId: number };

/** Lamport ownership epoch + peer id resolves simultaneous grabs identically.
 * Sequence prevents delayed motion packets from reversing time within an epoch. */
export function compareSnapshots(a: OwnedSnapshot, b: OwnedSnapshot): number {
  return (
    (a.generation ?? 0) - (b.generation ?? 0) ||
    (a.ownerVersion ?? 0) - (b.ownerVersion ?? 0) ||
    a.ownerId - b.ownerId ||
    (a.sequence ?? 0) - (b.sequence ?? 0)
  );
}

export function validSnapshot(value: unknown): value is EntitySnapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as EntitySnapshot;
  return (
    [s.pos, s.rot, s.vel, s.angvel].every(
      (v, i) =>
        Array.isArray(v) &&
        v.length === (i === 1 ? 4 : 3) &&
        v.every(Number.isFinite),
    ) &&
    s.rot.some((n) => n !== 0) &&
    (s.generation === undefined ||
      (Number.isSafeInteger(s.generation) && s.generation >= 0)) &&
    (s.held === undefined || typeof s.held === "boolean") &&
    (s.rackSlot === undefined ||
      (!s.held && Number.isSafeInteger(s.rackSlot) && s.rackSlot >= 0)) &&
    Number.isSafeInteger(s.ownerVersion) &&
    (s.ownerVersion ?? -1) >= 0 &&
    Number.isSafeInteger(s.sequence) &&
    (s.sequence ?? -1) >= 0 &&
    (s.gameData === undefined ||
      (s.gameData !== null &&
        typeof s.gameData === "object" &&
        !Array.isArray(s.gameData)))
  );
}
/** Loose ammunition never transfers. Keep the chamber, seated count and
 * bolt state for resume. A recent discharge can span a live pickup, but
 * has long expired by the time we recover a disconnected owner. */
export function transferGunData(
  data: NonNullable<EntitySnapshot["gameData"]>,
  offsetMs?: number,
) {
  const next = { ...data };
  delete next.swingPhase;
  delete next.swingAt;
  delete next.seated;
  delete next.reloadAt;
  for (const key of ["lastFire", "boltAt"]) {
    const stamp = data[key];
    if (
      offsetMs !== undefined &&
      typeof stamp === "number" &&
      Number.isFinite(stamp)
    )
      next[key] = stamp + offsetMs / 1000;
    else delete next[key];
  }
  return next;
}

/** Preserve free flight and attribution. Release a disconnected grip at rest. */
export function recoverSnapshot(
  s: OwnedSnapshot,
  ownerId: number,
): OwnedSnapshot {
  return {
    ...s,
    ...(s.gameData?.ammo !== undefined && !s.gameData.mine
      ? { gameData: transferGunData(s.gameData) }
      : {}),
    ownerId,
    ownerVersion: (s.ownerVersion ?? 0) + 1,
    held: false,
    sequence: 0,
    vel: s.held ? [0, 0, 0] : s.vel,
    angvel: s.held ? [0, 0, 0] : s.angvel,
  };
}
