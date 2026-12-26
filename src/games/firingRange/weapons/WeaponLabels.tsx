import type { WeaponStand } from "@/constants/weaponStands";
import { WorldSign } from "@/gameplay/interactions/WorldSign";
import { WEAPONS } from "@/gameplay/equipment/weapons";

const placards: Partial<Record<WeaponStand["weapon"], string[]>> = {
  dragon: [
    `${WEAPONS.dragon.name} · Assault Rifle`,
    "Talleres Brasa · Saltillo, México",
    "“We used to strip No. 12 for parts.",
    "Now it’s the first one signed out.”",
  ],
  kestrel: [
    "Kestrel · .44 Magnum",
    "Hadley Match · Worcester, MA",
    "“Six shots. The far plates",
    "are yours.”",
  ],
  b36: [
    "B-36 · Bolt Action",
    "Drahov · Ostrava, Czechia",
    "“We knew it could break the first plate.",
    "We built it for the second.”",
  ],
};

export function WeaponLabels({ stands }: { stands: WeaponStand[] }) {
  return stands.map(({ weapon, x, z, width, depth, side }) => {
    const placard = placards[weapon];
    return (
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
          lines={placard ?? [WEAPONS[weapon].name]}
          width={placard ? Math.min(1.65, side ? depth : width) : 1.08}
          height={placard ? 0.4 : 0.2}
        />
      </group>
    );
  });
}
