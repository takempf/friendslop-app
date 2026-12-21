import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Mesh, MeshBasicMaterial } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { ControlScreen } from "@/gameplay/interactions/ControlScreen";
import { LAB } from "@/constants/lab";
import { RANGE_DESK, trialButton } from "@/constants/range";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { WorldAction } from "@/gameplay/interactions/WorldAction";
import { WorldSign } from "@/gameplay/interactions/WorldSign";
import { PLATE_SCOPE } from "@/world/summit/plates";
import { aimState } from "@/engine/targeting/aimState";
import { useRangeSession } from "./FiringRangeProvider";
import { formatTime, RUN_SECONDS, type Trial } from "./trials/trials";

function drawTarget(ctx: CanvasRenderingContext2D) {
  ctx.lineWidth = 5;
  ctx.strokeStyle = ctx.fillStyle = "#f6f6f6";
  for (const r of [31, 19, 8]) {
    ctx.beginPath();
    ctx.arc(55, 34, r, 0, 2 * Math.PI);
    if (r === 8) ctx.fill();
    else ctx.stroke();
  }
}

export function RangeConsole({ active }: { active: boolean }) {
  const range = useRangeSession();
  const content = useMemo(
    () => ({
      title: "Firing range",
      action: "Reset practice",
      confirmation: "Practice reset",
      drawIcon: drawTarget,
      footer(element: HTMLElement) {
        let last: Trial["bests"] | undefined;
        const instructions = `Press Start at any lane. Clear both targets within ${RUN_SECONDS} seconds.`;
        element.textContent = instructions;
        return () => {
          const current = range.mine?.bests;
          if (current === last) return;
          last = current;
          const text = current?.some((t) => t !== null)
            ? "Personal bests     " +
              current
                .map(
                  (t, i) =>
                    `Lane ${i + 1}    ${t === null ? "—" : formatTime(t)}`,
                )
                .join("     /     ")
            : instructions;
          if (element.textContent !== text) element.textContent = text;
        };
      },
    }),
    [range],
  );

  return (
    <ControlScreen
      position={RANGE_DESK}
      yaw={Math.PI / 2}
      tilt={LAB.screenTilt}
      content={content}
      onReset={() => {
        if (active) range.world?.reset(PLATE_SCOPE);
      }}
    />
  );
}

const panel = { width: 0.86, height: 0.3, axis: "z" } as const;
// Extend the housing under the counter lip to meet the recessed front.
const housing = new RoundedBoxGeometry(0.94, 0.38, 0.24, 3, 0.03);
const cap = new RoundedBoxGeometry(panel.width, panel.height, 0.04, 3, 0.02);

export function LaneButton({
  lane,
  active,
}: {
  lane: number;
  active: boolean;
}) {
  const range = useRangeSession();
  const { heldEntityRef, outline } = useEquipment();
  const id = `range:start:${lane}`;
  const position = trialButton(lane);
  const button = useRef<Mesh<typeof cap, MeshBasicMaterial>>(null);
  const pressed = useRef(0);
  const [label, setLabel] = useState("START");
  useFrame((_, dt) => {
    const trial = range.lanes[lane];
    const busy = trial && trial.owner !== range.myId;
    const text = busy
      ? "IN USE"
      : trial?.status === "active"
        ? "RESTART"
        : "START";
    if (text !== label) setLabel(text);
    const face = button.current!;
    face.material.color.set(busy ? "#c1c7c9" : "#69f4bb");
    if (aimState.targetId === id) outline.addMesh(face);
    pressed.current = Math.max(0, pressed.current - dt);
    face.position.z = -0.02 - 0.014 * Math.min(1, pressed.current * 12);
  });
  return (
    <group position={position}>
      <mesh geometry={housing} position-z={-0.145}>
        <meshStandardMaterial
          color="#171c21"
          metalness={0.45}
          roughness={0.32}
        />
      </mesh>
      <mesh ref={button} geometry={cap} position-z={-0.02}>
        <meshBasicMaterial toneMapped={false} />
        <group position-z={0.022}>
          <WorldSign
            lettering
            lines={[label]}
            accent="#10281e"
            width={1.32}
            height={0.23}
          />
        </group>
      </mesh>
      <WorldAction
        id={id}
        position={position}
        panel={panel}
        allowWhileHolding
        onInteract={() => {
          if (!active) return;
          pressed.current = 0.16;
          range.start(EQUIPMENT[heldEntityRef.current]?.variant, lane);
        }}
      />
    </group>
  );
}
