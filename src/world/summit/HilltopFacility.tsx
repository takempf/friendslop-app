import { memo, useState } from "react";
import {
  CuboidCollider,
  RigidBody,
  TrimeshCollider,
} from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { createPanelLights } from "./lighting/panelLights";
import { HOOPS } from "@/constants/basketball";
import { BasketballHoop } from "@/games/basketball/hoop/BasketballHoop";
import { CourtScreens } from "@/games/basketball/displays/CourtScreens";
import { WeatherScreen } from "@/games/basketball/displays/WeatherScreen";
import { TimeScreen } from "@/games/basketball/displays/TimeScreen";
import { Basketballs } from "@/games/basketball/ball/Basketballs";
import { Scoreboard } from "@/games/basketball/displays/Scoreboard";
import { ScoreTicker } from "@/games/basketball/displays/ScoreTicker";
import { PlateMount, PracticePlates } from "./PracticePlates";
import { GateSigns } from "./fixtures/GateSigns";
import { RoomContents } from "./RoomContents";
import type { Architecture } from "./architecture/architecture";
import { rooms } from "./layout";
import { impactRef } from "@/gameplay/impacts/impactSurface";
import type { makePalette } from "./materials/materials";
import type { Daylight } from "@/world/environment/sky/Daylight";

type Palette = ReturnType<typeof makePalette>;
function Structure({ architecture }: { architecture: Architecture }) {
  useFrame(({ camera }) => architecture.update(camera));

  return (
    <>
      {architecture.pieces.map(({ mesh }) => (
        <primitive key={mesh.uuid} object={mesh} />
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
  architecture,
  palette,
  sky,
}: {
  liveScores?: boolean;
  architecture: Architecture;
  palette: Palette;
  sky: Daylight;
}) {
  return (
    <group>
      <Structure architecture={architecture} />
      <RoomContents zone="range">
        <PracticePlates />
      </RoomContents>
      <GateSigns />
      <CeilingLights />
      <RoomContents zone="court">
        <ScoreTicker live={liveScores} />
        <Scoreboard />
        <CourtScreens />
        <WeatherScreen weather={sky.weather} />
        <TimeScreen clock={sky.clock} />
      </RoomContents>
      {HOOPS.map((hoop) => (
        <BasketballHoop key={hoop.end} hoop={hoop} sky={sky} />
      ))}
      <Basketballs environment={palette.environment} />
    </group>
  );
});
