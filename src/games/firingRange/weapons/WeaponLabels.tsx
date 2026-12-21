import type { WeaponStand } from "@/constants/weaponStands";
import { WorldSign } from "@/gameplay/interactions/WorldSign";
import { WEAPONS } from "@/gameplay/equipment/weapons";

export function WeaponLabels({ stands }: { stands: WeaponStand[] }) {
  return stands.map(({ weapon, x, z, width, depth, side }) => (
    <group
      key={weapon}
      position={
        side
          ? [x + width / 2 + 0.002, 0.67, z]
          : [x, 0.67, z + depth / 2 + 0.002]
      }
      rotation-y={side ? Math.PI / 2 : 0}
    >
      <WorldSign
        lettering
        accent="#ffffff"
        lines={[WEAPONS[weapon].name]}
        width={1.08}
        height={0.2}
      />
    </group>
  ));
}
