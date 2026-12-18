import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { FiringRange } from "@/games/firingRange/FiringRange";
import { Physics } from "@react-three/rapier";
import { HilltopFacility } from "@/level/HilltopFacility";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { RemotePlayers } from "@/components/3d/RemotePlayers/RemotePlayers";
import { EquipmentSync } from "@/gameplay/EquipmentSync";
import { CRTRenderer } from "@/components/3d/CRTRenderer/CRTRenderer";
import { PartlyCloudySky } from "@/components/3d/PartlyCloudySky/PartlyCloudySky";
import { TargetingManager } from "@/targeting/TargetingManager";
import { GRAVITY } from "@/constants/physics";
import type { ReactNode } from "react";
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
  benchmarkTime,
}: {
  active: boolean;
  sceneHeight: number;
  outputHeight: number;
  generation?: number;
  children?: ReactNode;
  benchmarkTime?: () => number;
}) {
  return (
    <>
      <PartlyCloudySky time={benchmarkTime} key={`sky-${generation}`} />
      <EquipmentProvider>
        {children}

        <FiringRangeProvider>
          <Physics
            gravity={[0, GRAVITY, 0]}
            timeStep={PHYSICS_STEP}
            updatePriority={PHYSICS_PRIORITY}
          >
            <TargetingManager />
            <HilltopFacility liveScores={!benchmarkTime} />
            <FirstPersonPlayer active={active} />
            <FiringRange active={active} />
            <RemotePlayers />
            <EquipmentSync />
          </Physics>
        </FiringRangeProvider>
      </EquipmentProvider>
      {(gameConfig.crtEnabled || gameConfig.ditherEnabled) && (
        <CRTRenderer
          key={`post-${generation}`}
          sceneHeight={sceneHeight}
          scanlines={outputHeight / 6}
        />
      )}
    </>
  );
}
