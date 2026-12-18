import { useEffect, useState, useRef, type ReactNode } from "react";
import type { Group } from "three";
import { exteriorVisible } from "./visibility";
import { useFrame } from "@react-three/fiber";
import { landscapeHaze, terrainFinish } from "./terrainFinish";
import { createLandscape, WATER_Y } from "./terrain";

export function Landscape({ children }: { children: ReactNode }) {
  const [landscape] = useState(createLandscape);
  const breeze = useRef(landscape.breeze);
  const outside = useRef<Group>(null);
  useFrame(({ clock, camera }) => {
    if (outside.current) outside.current.visible = exteriorVisible(camera);
    breeze.current.value = clock.elapsedTime;
  });
  useEffect(() => () => landscape.dispose(), [landscape]);
  return (
    <group ref={outside}>
      {children}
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
    </group>
  );
}
