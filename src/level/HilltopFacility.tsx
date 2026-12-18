import { memo, useEffect, useState } from "react";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { createPanelLights } from "./panelLights";
import { HOOPS } from "@/constants/basketball";
import { BasketballHoop } from "@/components/3d/BasketballHoop/BasketballHoop";
import { Basketballs } from "@/components/3d/Basketballs/Basketballs";
import { Scoreboard } from "@/components/3d/Scoreboard/Scoreboard";
import { ResetButton } from "@/components/3d/ResetButton/ResetButton";
import { ScoreTicker } from "@/components/3d/ScoreTicker/ScoreTicker";
import { PlateMount, PracticePlates } from "./PracticePlates";
import { GateSigns } from "./GateSigns";
import { batchRoom } from "./geometry";
import { rooms } from "./layout";
import { makePalette } from "./materials";

function Architecture() {
  const [palette] = useState(makePalette);
  const [meshes] = useState(() => rooms.flatMap(batchRoom));
  useEffect(
    () => () => {
      for (const { geometry } of meshes) geometry.dispose();
      palette.dispose();
    },
    [palette, meshes],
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
          {room.colliders.map(
            ({ center, size: [x, y, z], restitution, plate }, i) =>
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
  useFrame(({ camera }) => lights.update(camera.position.z));
  return <primitive object={lights.group} />;
}

export const HilltopFacility = memo(function HilltopFacility({
  liveScores = true,
}: {
  liveScores?: boolean;
}) {
  return (
    <group>
      <Architecture />
      <PracticePlates />
      <GateSigns />
      <CeilingLights />
      <ScoreTicker live={liveScores} />
      {HOOPS.map((hoop) => (
        <BasketballHoop key={hoop.end} hoop={hoop} />
      ))}
      <Scoreboard />
      <ResetButton />
      <Basketballs />
    </group>
  );
});
