import { useEffect, useState } from "react";
import { gates } from "./fixtures";
import { gateInk, directionsInk } from "@/world/summit/materials/markings";

function Lettering({
  gate,
  returning = false,
}: {
  gate: (typeof gates)[keyof typeof gates];
  returning?: boolean;
}) {
  const height = returning ? gate.returnHeight : 1.74;
  const [ink] = useState(() => gateInk(gate, returning, height));
  useEffect(() => () => ink.dispose(), [ink]);
  return (
    <mesh
      position={[
        0,
        gate.clearance + (returning ? 0.15 + height / 2 : gate.height / 2),
        (returning ? -1 : 1) * (gate.depth / 2 + 0.015),
      ]}
      rotation={[0, returning ? Math.PI : 0, 0]}
    >
      <planeGeometry args={[gate.width, height]} />
      <meshBasicMaterial map={ink} alphaTest={0.42} toneMapped={false} />
    </mesh>
  );
}

function Directory({ returning = false }: { returning?: boolean }) {
  const [directions] = useState(() => directionsInk(returning));
  useEffect(() => () => directions.dispose(), [directions]);
  const side = returning ? -1 : 1;
  return (
    <mesh
      position={[2 + side * 0.065, 6.68, -20]}
      rotation-y={(side * Math.PI) / 2}
    >
      <planeGeometry args={[9.8, 0.88]} />
      <meshBasicMaterial map={directions} alphaTest={0.42} toneMapped={false} />
    </mesh>
  );
}

export function GateSigns() {
  return (
    <>
      <Directory />
      <Directory returning />
      {Object.values(gates).map((gate) => (
        <group
          key={gate.number}
          position={gate.center}
          rotation={[0, gate.yaw, 0]}
        >
          <Lettering gate={gate} />
          <Lettering gate={gate} returning />
        </group>
      ))}
    </>
  );
}
