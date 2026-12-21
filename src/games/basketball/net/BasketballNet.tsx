import { useRef, useState } from "react";
import type * as THREE from "three";
import { gameConfig } from "@/config";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { usePhysicsAnimation } from "@/engine/physics/usePhysicsAnimation";
import { createNet, stepNet, drawNet, cordProfile, CORD_COUNT } from "./net";

interface NetProps {
  position: [number, number, number];
}

export function BasketballNet({ position }: NetProps) {
  const { bodyRefs } = useEquipment();
  const cords = useRef<THREE.InstancedMesh>(null);
  const [net] = useState(createNet);
  usePhysicsAnimation(
    (dt) =>
      stepNet(net, dt, position, bodyRefs.current, gameConfig.funnelStrength),
    (alpha) => {
      if (cords.current) drawNet(net, cords.current, alpha);
    },
  );
  return (
    <instancedMesh
      ref={cords}
      args={[undefined, undefined, CORD_COUNT]}
      position={position}
    >
      <latheGeometry args={[cordProfile, 6]} />
      <meshStandardMaterial
        color="#e7e4da"
        emissive="#62615b"
        roughness={0.9}
      />
    </instancedMesh>
  );
}
