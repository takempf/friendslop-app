import { useEffect, useState, useRef, type ReactNode } from "react";
import type { Group } from "three";
import { facilityView } from "@/world/summit/architecture/visibility";
import { useFrame } from "@react-three/fiber";
import type { Daylight } from "../sky/Daylight";
import { createPrecipitation } from "../weather/precipitation";
import { gameConfig } from "@/config";
import { basinZ, lakeWidth, windowX } from "./grid";
import { lakeFinish, terrainFinish } from "./terrainFinish";
import { createLandscape, WATER_Y } from "./terrain";

export function Landscape({
  children,
  sky,
}: {
  children: ReactNode;
  sky: Daylight;
}) {
  const weather = sky.weather;
  const [landscape] = useState(() => createLandscape(weather));
  const [ground] = useState(() => terrainFinish(weather));
  const [water] = useState(() =>
    lakeFinish(landscape.depth, landscape.detail, weather),
  );
  const [precipitation] = useState(() => createPrecipitation(sky));
  const outside = useRef<Group>(null);
  useFrame(({ camera }) => {
    const view = facilityView(camera);
    if (outside.current) outside.current.visible = view.exterior;
    if (!view.exterior) return;
    landscape.update(camera, view);
    precipitation.update(view, gameConfig.effects);
  });
  useEffect(
    () => () => {
      landscape.dispose();
      precipitation.dispose();
    },
    [landscape, precipitation],
  );
  return (
    <group ref={outside}>
      {children}
      <primitive object={precipitation.sheets} />
      {precipitation.meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
      <mesh geometry={landscape.terrain}>
        <meshLambertMaterial
          vertexColors
          map={landscape.detail}
          onBeforeCompile={ground}
        />
      </mesh>
      {landscape.forest.map((trees) => (
        <primitive key={trees.uuid} object={trees} />
      ))}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[windowX, WATER_Y, basinZ]}
      >
        <planeGeometry args={[lakeWidth, lakeWidth]} />
        <meshLambertMaterial onBeforeCompile={water} />
      </mesh>
    </group>
  );
}
