import { useEffect, useState } from "react";
import { createLandscape, WATER_Y } from "./terrain";

export function Landscape() {
  const [landscape] = useState(createLandscape);
  useEffect(() => () => landscape.dispose(), [landscape]);
  return (
    <>
      <mesh geometry={landscape.terrain}>
        <meshLambertMaterial vertexColors map={landscape.detail} />
      </mesh>
      {landscape.forest.map((trees) => (
        <primitive key={trees.uuid} object={trees} />
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, WATER_Y, -10]}>
        <planeGeometry args={[1024, 1024]} />
        <meshLambertMaterial color="#397584" />
      </mesh>
    </>
  );
}
