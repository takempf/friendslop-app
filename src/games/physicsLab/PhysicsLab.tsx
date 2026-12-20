import { ControlScreen } from "@/components/3d/ControlScreen/ControlScreen";
import { BLAST_BAY, DROP_RESET, LAB, PEGS, POOL } from "@/constants/lab";
import { PegShadows } from "./PegShadows";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { WorldSign } from "@/gameplay/WorldSign";
import { LAB_GUNS } from "@/gameplay/equipment";
import { WEAPONS } from "@/games/firingRange/weapons";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";

const accent = "#66f5c7";
const side = Math.PI / 2;
const labControls = {
  title: "Physics lab",
  action: "Reset lab",
  confirmation: "Lab reset",
  footer: "Restores all experiments for everyone",
  drawIcon(ctx: CanvasRenderingContext2D) {
    // Newton's cradle with one weight raised.
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.strokeStyle = ctx.fillStyle = "#f6f6f6";
    ctx.beginPath();
    ctx.moveTo(4, 4);
    ctx.lineTo(106, 4);
    for (const x of [13, 34, 55, 76]) {
      ctx.moveTo(x, 4);
      ctx.lineTo(x === 76 ? 100 : x, x === 76 ? 50 : 56);
    }
    ctx.stroke();
    for (const x of [13, 34, 55, 100]) {
      ctx.beginPath();
      ctx.arc(x, x === 100 ? 50 : 56, 9.5, 0, Math.PI * 2);
      ctx.fill();
    }
  },
};

export function PhysicsLab({
  active,
  onReset,
}: {
  active: boolean;
  onReset: () => void;
}) {
  const { heldEntityRef } = useEquipment();
  const range = useRangeSession();
  function reset() {
    if (!active) return;
    onReset();
    if (LAB_GUNS.some((g) => g.id === heldEntityRef.current)) range.restock();
  }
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
      {[LAB.reset, DROP_RESET].map((position) => (
        <ControlScreen
          key={position[0]}
          position={position}
          yaw={side}
          tilt={LAB.screenTilt}
          content={labControls}
          onReset={reset}
        />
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
