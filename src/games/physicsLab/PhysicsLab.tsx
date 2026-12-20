import { Fragment } from "react";
import { BLAST_BAY, DROP_RESET, LAB, PEGS, POOL } from "@/constants/lab";
import { PegShadows } from "./PegShadows";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { WorldSign } from "@/gameplay/WorldSign";
import { WorldAction } from "@/gameplay/WorldAction";
import { LAB_GUNS } from "@/gameplay/equipment";
import { WEAPONS } from "@/games/firingRange/weapons";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";

const accent = "#66f5c7";
const side = Math.PI / 2;
const resetPanel = { width: 0.95, height: 0.35 };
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
      {[LAB.reset, DROP_RESET].map((position, i) => (
        <Fragment key={i}>
          <group position={position} rotation-y={side}>
            <WorldSign lines={["RESET LAB"]} {...resetPanel} accent={accent} />
          </group>
          <WorldAction
            id={i === 0 ? "lab:reset" : "lab:reset-drop"}
            allowWhileHolding
            position={position}
            panel={resetPanel}
            onInteract={() => {
              if (!active) return;
              onReset();
              if (LAB_GUNS.some((g) => g.id === heldEntityRef.current))
                range.restock();
            }}
          />
        </Fragment>
      ))}
      <PegShadows />
      <group
        position={[LAB.pivot[0] - 7.5, 4.28, LAB.pivot[2]]}
        rotation-y={side}
      >
        <WorldSign
          lines={["C   /   IMPACT", "RELEASE THE PENDULUM"]}
          width={5.3}
          height={1.1}
          accent={accent}
        />
      </group>
      <group
        position={[POOL.x + 8, 3.45, LAB.z + LAB.halfWidth - 0.24]}
        rotation-y={Math.PI}
      >
        <WorldSign
          lines={["A   /   LOAD", "BREAK THE UPRIGHTS"]}
          width={4.3}
          height={0.93}
          accent={accent}
        />
      </group>
      <group position={[POOL.x + 2, 2.4, LAB.z - LAB.halfWidth + 0.24]}>
        <WorldSign
          lines={["B   /   FLOTATION", "TIMBER   /   STEEL   /   STONE"]}
          width={4.8}
          height={1}
          accent={accent}
        />
      </group>
      <group
        position={[LAB.dummy[0] - 1, 3.45, LAB.z + LAB.halfWidth - 0.24]}
        rotation-y={Math.PI}
      >
        <WorldSign
          lines={["D   /   ARTICULATION"]}
          width={4.2}
          height={0.66}
          accent={accent}
        />
      </group>
      <group
        position={[PEGS.wall + 0.04, 3.4, DROP_RESET[2]]}
        rotation-y={side}
      >
        <WorldSign
          lines={["E   /   DROP TEST", "SHOOT ANY DUMMY OR THE YELLOW STOP"]}
          width={5.3}
          height={1.1}
          accent={accent}
        />
      </group>
      <group
        position={[BLAST_BAY.x, 3.45, LAB.z + LAB.halfWidth - 0.24]}
        rotation-y={Math.PI}
      >
        <WorldSign
          lines={["F   /   BLAST TEST", "SHOOT THE ORANGE DRUMS"]}
          width={4.6}
          height={1}
          accent="#ff872f"
        />
      </group>
    </>
  );
}
