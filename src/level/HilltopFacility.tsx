import { memo, useEffect, useState } from "react";
import {
  CuboidCollider,
  RigidBody,
  TrimeshCollider,
} from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { createPanelLights } from "./panelLights";
import { HOOPS } from "@/constants/basketball";
import { BasketballHoop } from "@/components/3d/BasketballHoop/BasketballHoop";
import { CourtScreens } from "@/components/3d/CourtScreens/CourtScreens";
import { Basketballs } from "@/components/3d/Basketballs/Basketballs";
import { Scoreboard } from "@/components/3d/Scoreboard/Scoreboard";
import { ScoreTicker } from "@/components/3d/ScoreTicker/ScoreTicker";
import { PlateMount, PracticePlates } from "./PracticePlates";
import { GateSigns } from "./GateSigns";
import { batchRoom } from "./geometry";
import { rooms } from "./layout";
import { impactRef } from "./impactSurface";
import type { makePalette } from "./materials";
import type { Daylight } from "./Daylight";

type Palette = ReturnType<typeof makePalette>;
function Architecture({ palette }: { palette: Palette }) {
  const [meshes] = useState(() => rooms.flatMap(batchRoom));
  useEffect(
    () => () => {
      for (const { geometry } of meshes) geometry.dispose();
    },
    [meshes],
  );

  return (
    <>
      {meshes.map(({ zone, finish, geometry }) => (
        <mesh
          key={geometry.uuid}
          geometry={geometry}
          material={
            finish === "glass" ? palette.glass[zone] : palette.materials[finish]
          }
          castShadow={
            finish !== "glass" && finish !== "warm" && finish !== "cool"
          }
          receiveShadow={finish !== "glass"}
        />
      ))}
      {rooms.map((room) => (
        <RigidBody key={room.zone} type="fixed" colliders={false}>
          {room.meshColliders.map(
            ({ vertices, indices, restitution, finish }, i) => (
              <TrimeshCollider
                ref={impactRef(finish)}
                key={i}
                args={[vertices, indices]}
                restitution={restitution}
              />
            ),
          )}
          {room.colliders.map(
            ({ center, size: [x, y, z], restitution, plate, finish }, i) =>
              plate ? (
                <PlateMount
                  key={i}
                  id={plate.id}
                  center={center}
                  size={[x, y, z]}
                  restitution={restitution}
                />
              ) : (
                <CuboidCollider
                  ref={impactRef(finish)}
                  key={i}
                  position={center}
                  args={[x / 2, y / 2, z / 2]}
                  restitution={restitution}
                />
              ),
          )}
        </RigidBody>
      ))}
    </>
  );
}

function CeilingLights() {
  const [lights] = useState(createPanelLights);
  useFrame(({ camera }) => lights.update(camera.position.x, camera.position.z));
  return <primitive object={lights.group} />;
}

export const HilltopFacility = memo(function HilltopFacility({
  liveScores = true,
  palette,
  sky,
}: {
  liveScores?: boolean;
  palette: Palette;
  sky: Daylight;
}) {
  return (
    <group>
      <Architecture palette={palette} />
      <PracticePlates />
      <GateSigns />
      <CeilingLights />
      <ScoreTicker live={liveScores} />
      {HOOPS.map((hoop) => (
        <BasketballHoop key={hoop.end} hoop={hoop} sky={sky} />
      ))}
      <Scoreboard />
      <CourtScreens />
      <Basketballs environment={palette.environment} />
    </group>
  );
});
