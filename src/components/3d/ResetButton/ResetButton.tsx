import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  GOAL_BAY,
  INTERACTION_RANGE,
  RESET_BUTTON_SIZE,
  RESET_BUTTON_Y,
  type SCOREBOARDS,
} from "@/constants/basketball";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { useGameSync } from "@/sync/GameSyncProvider";
import { aimState } from "@/targeting/aimState";
import { gameFont } from "@/utils/gameFont";
import { sharedOutlineMat, sharedStrokeMat } from "@/utils/outlineMaterial";
import { led } from "../ledDisplay";

const { width, height, depth } = RESET_BUTTON_SIZE;
const housing = new RoundedBoxGeometry(width, height, depth - 0.025, 3, 0.032);
const cap = new RoundedBoxGeometry(width - 0.08, height - 0.08, 0.04, 2, 0.018);

function createLabelTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ctx.strokeStyle = "#fff";
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(63, 64, 39, -Math.PI * 0.78, Math.PI * 0.96);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(21, 14);
  ctx.lineTo(21, 53);
  ctx.lineTo(60, 53);
  ctx.fill();
  ctx.font = gameFont(88, 800);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("RESET", 319, 69);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const idle = new THREE.Color("#243344");
const available = new THREE.Color(led.cyan);
const selected = new THREE.Color(led.gold);
const flash = new THREE.Color("#ffffff");

// One mesh for the entire dotted run. Continue over the sill to the screen.
function dottedLine() {
  const start = height / 2;
  const length = GOAL_BAY.sill - RESET_BUTTON_Y - start;
  const count = Math.round(length / 0.125);
  const lens = new THREE.CircleGeometry(0.029, 20);
  const rim = new THREE.RingGeometry(0.029, 0.036, 20);
  const dot = mergeGeometries([lens, rim]);
  const colors = new Float32Array(dot.getAttribute("position").count * 3);
  colors.fill(0.025);
  colors.fill(1, 0, lens.getAttribute("position").count * 3);
  colors.fill(2, 0, 3); // brighter lens centre
  dot.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const dots = Array.from({ length: count }, (_, i) =>
    dot.clone().translate(0, start + ((i + 0.5) * length) / count, 0.005),
  );
  dots.push(
    dot.rotateX(-Math.PI / 2).translate(0, start + length + 0.005, -0.08),
  );
  return mergeGeometries(dots);
}
const line = dottedLine();

export function ResetButton({
  board,
}: {
  board: (typeof SCOREBOARDS)[number];
}) {
  const { heldEntityRef, heldPropRef } = useEquipment();
  const { subscribeToReset } = useGameSync();
  const outline = useRef<THREE.Group>(null);
  const dots = useRef<THREE.MeshBasicMaterial>(null);
  const feedback = useRef(0);
  const [label] = useState(createLabelTexture);
  useEffect(() => () => label.dispose(), [label]);

  useEffect(
    () =>
      subscribeToReset(() => {
        feedback.current = 1;
      }),
    [subscribeToReset],
  );

  useFrame(({ camera }, delta) => {
    const focused = aimState.targetId === board.id;
    const ready =
      !aimState.isManualAiming &&
      heldEntityRef.current < 0 &&
      !heldPropRef.current &&
      board.button.distanceTo(camera.position) <= INTERACTION_RANGE;
    if (outline.current) outline.current.visible = focused;
    dots.current?.color
      .copy(focused ? selected : ready ? available : idle)
      .lerp(flash, feedback.current);
    feedback.current = Math.max(0, feedback.current - delta * 2.5);
  });

  return (
    <group position={[0, board.button.y, 0]}>
      <mesh geometry={line}>
        <meshBasicMaterial ref={dots} toneMapped={false} vertexColors />
      </mesh>
      <group position={[0, 0, (depth - 0.025) / 2]}>
        <mesh geometry={housing}>
          <meshStandardMaterial
            color="#1c2330"
            roughness={0.43}
            metalness={0.25}
          />
        </mesh>
        <group ref={outline} visible={false}>
          <mesh renderOrder={1} geometry={housing} material={sharedStrokeMat} />
          <mesh
            renderOrder={2}
            geometry={housing}
            material={sharedOutlineMat}
          />
        </group>
      </group>
      <mesh geometry={cap} position={[0, 0, depth - 0.02]}>
        <meshStandardMaterial
          color="#ed4816"
          emissive="#ae240a"
          emissiveIntensity={0.45}
          roughness={0.35}
        />
      </mesh>
      <mesh position={[0, 0, depth + 0.001]}>
        <planeGeometry args={[0.6, 0.15]} />
        <meshBasicMaterial map={label} transparent />
      </mesh>
    </group>
  );
}
