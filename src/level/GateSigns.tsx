import { useEffect, useState } from "react";
import { gates } from "./fixtures";
import { gateInk, directionsInk } from "./markings";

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
        returning ? -0.235 : 0.235,
      ]}
      rotation={[0, returning ? Math.PI : 0, 0]}
    >
      <planeGeometry args={[gate.width, height]} />
      <meshBasicMaterial map={ink} alphaTest={0.42} toneMapped={false} />
    </mesh>
  );
}

export function GateSigns() {
  const [directions] = useState(directionsInk);
  useEffect(() => () => directions.dispose(), [directions]);
  return (
    <>
      <mesh position={[-1.823, 2.75, -20]} rotation-y={Math.PI / 2}>
        <planeGeometry args={[6.4, 0.8]} />
        <meshBasicMaterial
          map={directions}
          alphaTest={0.42}
          toneMapped={false}
        />
      </mesh>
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
