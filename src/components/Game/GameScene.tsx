import { WorldAudio } from "@/audio/WorldAudio";
import { WorldProps } from "@/gameplay/props/WorldProps";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { FiringRange } from "@/games/firingRange/FiringRange";
import { Physics } from "@react-three/rapier";
import { HilltopFacility } from "@/level/HilltopFacility";
import { createArchitecture } from "@/level/architecture";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { RemotePlayers } from "@/components/3d/RemotePlayers/RemotePlayers";
import { EquipmentSync } from "@/gameplay/EquipmentSync";
import { CRTRenderer } from "@/components/3d/CRTRenderer/CRTRenderer";
import { PartlyCloudySky } from "@/components/3d/PartlyCloudySky/PartlyCloudySky";
import { TargetingManager } from "@/targeting/TargetingManager";
import { GRAVITY } from "@/constants/physics";
import { type ReactNode, type RefObject, useState, useEffect } from "react";
import type { SummitProps } from "@/level/props";
import { makePalette } from "@/level/materials";
import { Daylight } from "@/level/Daylight";
import { PHYSICS_PRIORITY, PHYSICS_STEP } from "@/gameplay/frameOrder";
import { EquipmentProvider } from "@/gameplay/EquipmentContext";
import { gameConfig } from "@/config";

/** Shared by the live session and the offline render benchmark. */
export function GameScene({
  active,
  sceneHeight,
  outputHeight,
  generation = 0,
  children,
  benchmark,
}: {
  active: boolean;
  sceneHeight: number;
  outputHeight: number;
  generation?: number;
  children?: ReactNode;
  benchmark?: {
    skyTime: () => number;
    now: () => number;
    player: ReactNode;
    props: RefObject<SummitProps | null>;
  };
}) {
  const [palette] = useState(makePalette);
  const [architecture] = useState(() => createArchitecture(palette));
  useEffect(() => () => architecture.dispose(), [architecture]);
  const [sky] = useState(() => new Daylight());
  useEffect(() => () => palette.dispose(), [palette]);
  const filtering = gameConfig.anisotropy;
  useEffect(() => palette.setAnisotropy(filtering), [palette, filtering]);
  return (
    <>
      <PartlyCloudySky
        casters={architecture.casters}
        sky={sky}
        time={benchmark?.skyTime}
        key={`sky-${generation}`}
      />
      <EquipmentProvider>
        {children}

        <FiringRangeProvider now={benchmark?.now}>
          <Physics
            gravity={[0, GRAVITY, 0]}
            timeStep={PHYSICS_STEP}
            updatePriority={PHYSICS_PRIORITY}
          >
            {!benchmark && <WorldAudio />}
            <TargetingManager />
            <HilltopFacility
              architecture={architecture}
              liveScores={!benchmark}
              palette={palette}
              sky={sky}
            />
            <WorldProps
              active={active}
              probe={palette.probes.lab}
              environment={palette.environment}
              propsRef={benchmark?.props}
            />
            {benchmark?.player ?? <FirstPersonPlayer active={active} />}
            <FiringRange active={active} environment={palette.environment} />
            <RemotePlayers probes={palette.probes} />
            <EquipmentSync />
          </Physics>
        </FiringRangeProvider>
      </EquipmentProvider>
      {(sceneHeight !== outputHeight ||
        gameConfig.antiAliasing !== "off" ||
        gameConfig.sharpness > 0 ||
        gameConfig.brightness !== 1 ||
        gameConfig.gamma !== 1 ||
        gameConfig.crtEnabled ||
        gameConfig.ditherEnabled ||
        gameConfig.ambientOcclusion) && (
        <CRTRenderer
          key={`post-${generation}-${gameConfig.ambientOcclusion}-${gameConfig.antiAliasing}`}
          sceneHeight={sceneHeight}
        />
      )}
    </>
  );
}
