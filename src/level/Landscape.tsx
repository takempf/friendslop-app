import { useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { landscapeHaze, terrainFinish } from "./terrainFinish";
import { createLandscape, WATER_Y } from "./terrain";

export function Landscape() {
  const [landscape] = useState(createLandscape);
  useFrame(({ clock }) => {
    // eslint-disable-next-line react-hooks/immutability
    landscape.breeze.value = clock.elapsedTime;
  });
  useEffect(() => () => landscape.dispose(), [landscape]);
  return (
    <>
      <mesh geometry={landscape.terrain}>
        <meshLambertMaterial
          vertexColors
          map={landscape.detail}
          onBeforeCompile={terrainFinish}
        />
      </mesh>
      {landscape.forest.map((trees) => (
        <primitive key={trees.uuid} object={trees} />
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, WATER_Y, -10]}>
        <planeGeometry args={[2100, 2100]} />
        <meshLambertMaterial color="#296678" onBeforeCompile={landscapeHaze} />
      </mesh>
    </>
  );
}
