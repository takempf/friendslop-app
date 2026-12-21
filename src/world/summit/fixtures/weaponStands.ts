import type { WeaponStand } from "@/constants/weaponStands";
import type { Room } from "@/world/summit/layout";

export function weaponStands(room: Room, stands: WeaponStand[]) {
  for (const { x, z, width, depth } of stands) {
    room.solid("obsidian", [x, 0.455, z], [width, 0.91, depth]);
    // A thin luminous insert, just proud of the stone at the grip contacts.
    room.trim("cool", [x, 0.914, z], [width - 0.14, 0.01, depth - 0.14]);
  }
}
