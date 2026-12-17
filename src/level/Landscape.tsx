import { useEffect, useState } from "react";
import { createLandscape, WATER_Y } from "./terrain";

export function Landscape() {
  const [landscape] = useState(createLandscape);
  useEffect(() => () => landscape.dispose(), [landscape]);
  return (
    <>
      <mesh geometry={landscape.terrain}>
        <meshLambertMaterial vertexColors />
      </mesh>
      <primitive object={landscape.forest} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, WATER_Y, -10]}>
        <planeGeometry args={[320, 320]} />
        <meshStandardMaterial color="#3d8596" roughness={0.26} />
      </mesh>
    </>
  );
}
