import { LAB } from "@/constants/lab";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { WorldSign } from "@/gameplay/WorldSign";
import { WorldAction } from "@/gameplay/WorldAction";
import { LAB_GUNS } from "@/gameplay/equipment";
import { WEAPONS } from "@/games/firingRange/weapons";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";

const accent = "#66f5c7";
const side = Math.PI / 2;
export function PhysicsLab({
  active,
  onReset,
}: {
  active: boolean;
  onReset: () => void;
}) {
  const { heldEntityRef } = useEquipment();
  const range = useRangeSession();
  return (
    <>
      {LAB_GUNS.map(({ id, variant, spawn }) => (
        <group
          key={id}
          position={[LAB.rackX + 0.56, 0.48, spawn[2]]}
          rotation-y={side}
        >
          <WorldSign
            lines={[WEAPONS[variant!].name]}
            width={1.02}
            height={0.24}
            accent={accent}
          />
        </group>
      ))}
      <group position={LAB.reset} rotation-y={side}>
        <WorldSign
          lines={["RESET LAB"]}
          width={0.95}
          height={0.35}
          accent={accent}
        />
      </group>
      <WorldAction
        id="lab:reset"
        allowWhileHolding
        position={LAB.reset}
        onInteract={() => {
          if (!active) return;
          onReset();
          if (LAB_GUNS.some((g) => g.id === heldEntityRef.current))
            range.restock();
        }}
      />
      <group position={[LAB.back + 0.4, 5.2, LAB.pivot[2]]} rotation-y={side}>
        <WorldSign
          lines={["C   /   IMPACT", "RELEASE THE PENDULUM"]}
          width={5.3}
          height={1.1}
          accent={accent}
        />
      </group>
      <group position={[-11, 3.45, -10.82]} rotation-y={Math.PI}>
        <WorldSign
          lines={["A   /   LOAD", "BREAK THE UPRIGHTS"]}
          width={4.3}
          height={0.93}
          accent={accent}
        />
      </group>
      <group position={[-17, 2.4, -29.18]}>
        <WorldSign
          lines={["B   /   FLOTATION", "TIMBER   /   STEEL   /   STONE"]}
          width={4.8}
          height={1}
          accent={accent}
        />
      </group>
      <group position={[-23, 3.45, -10.82]} rotation-y={Math.PI}>
        <WorldSign
          lines={["D   /   ARTICULATION"]}
          width={4.2}
          height={0.66}
          accent={accent}
        />
      </group>
    </>
  );
}
