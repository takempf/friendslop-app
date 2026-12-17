import { useRef, useState } from "react";
import type * as THREE from "three";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { usePhysicsAnimation } from "@/gameplay/usePhysicsAnimation";
import { createNet, stepNet, drawNet, cordProfile, CORD_COUNT } from "./net";

interface NetProps {
  position: [number, number, number];
}

export function BasketballNet({ position }: NetProps) {
  const { bodyRefs } = useEquipment();
  const cords = useRef<THREE.InstancedMesh>(null);
  const [net] = useState(createNet);
  usePhysicsAnimation(
    (dt) => stepNet(net, dt, position, bodyRefs.current),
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
        color="#fffdf6"
        emissive="#88877e"
        roughness={0.9}
      />
    </instancedMesh>
  );
}
