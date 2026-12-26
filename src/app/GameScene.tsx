import { useLoader } from "@react-three/fiber";
import { TextureLoader } from "three";
import moonUrl from "@/world/environment/sky/moon.webp";
import { WorldAudio } from "@/engine/audio/WorldAudio";
import { WorldProps } from "@/gameplay/props/WorldProps";
import { FiringRangeProvider } from "@/games/firingRange/FiringRangeProvider";
import { FiringRange } from "@/games/firingRange/FiringRange";
import { kestrelMaps } from "@/games/firingRange/weapons/kestrelFinish";
import { dragonMaps } from "@/games/firingRange/weapons/dragonFinish";
import { Physics } from "@react-three/rapier";
import { HilltopFacility } from "@/world/summit/HilltopFacility";
import { createArchitecture } from "@/world/summit/architecture/architecture";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import { RemotePlayers } from "@/gameplay/player/remote/RemotePlayers";
import { EquipmentSync } from "@/gameplay/equipment/EquipmentSync";
import {
  CRTRenderer,
  DirectRenderer,
} from "@/engine/rendering/postprocessing/CRTRenderer";
import { PartlyCloudySky } from "@/world/environment/sky/PartlyCloudySky";
import { TargetingManager } from "@/engine/targeting/TargetingManager";
import { GRAVITY } from "@/constants/physics";
import { type ReactNode, type RefObject, useState, useEffect } from "react";
import type { SummitProps } from "@/world/summit/props";
import { makePalette } from "@/world/summit/materials/materials";
import { Daylight } from "@/world/environment/sky/Daylight";
import { PHYSICS_PRIORITY, PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { EquipmentProvider } from "@/gameplay/equipment/EquipmentContext";
import { gameConfig } from "@/config";

interface GameSceneProps {
  active: boolean;
  sceneHeight: number;
  outputHeight: number;
  generation?: number;
  children?: ReactNode;
  benchmark?: {
    skyTime: () => number;
    sky: Daylight;
    lighting: ReturnType<typeof makePalette>["lighting"];
    now: () => number;
    player: ReactNode;
    props: RefObject<SummitProps | null>;
  };
}

/** Let Rapier and the scene textures suspend before allocating the level.
 * React retries an uncommitted subtree from scratch on each suspension. */
export function GameScene(props: GameSceneProps) {
  useLoader.preload(TextureLoader, dragonMaps);
  useLoader.preload(TextureLoader, kestrelMaps);
  return (
    <Physics
      gravity={[0, GRAVITY, 0]}
      timeStep={PHYSICS_STEP}
      updatePriority={PHYSICS_PRIORITY}
    >
      <LoadedScene {...props} />
    </Physics>
  );
}

function LoadedScene({
  active,
  sceneHeight,
  outputHeight,
  generation = 0,
  children,
  benchmark,
}: GameSceneProps) {
  const moonSurface = useLoader(TextureLoader, moonUrl);
  useLoader(TextureLoader, dragonMaps);
  useLoader(TextureLoader, kestrelMaps);
  const [palette] = useState(() => makePalette(benchmark?.lighting));
  const [architecture] = useState(() => createArchitecture(palette));
  useEffect(() => () => architecture.dispose(), [architecture]);
  const [sky] = useState(() => benchmark?.sky ?? new Daylight());
  useEffect(() => () => palette.dispose(), [palette]);
  const filtering = gameConfig.anisotropy;
  useEffect(() => palette.setAnisotropy(filtering), [palette, filtering]);
  const post =
    sceneHeight !== outputHeight ||
    gameConfig.antiAliasing !== "off" ||
    gameConfig.sharpness > 0 ||
    gameConfig.brightness !== 1 ||
    gameConfig.gamma !== 1 ||
    gameConfig.crtEnabled ||
    gameConfig.ditherEnabled ||
    gameConfig.ambientOcclusion;
  return (
    <>
      <PartlyCloudySky
        moonSurface={moonSurface}
        casters={architecture.casters}
        lighting={palette.lighting}
        sky={sky}
        sunMask={post}
        time={benchmark?.skyTime}
        key={`sky-${generation}`}
      />
      <EquipmentProvider>
        {children}

        <FiringRangeProvider now={benchmark?.now}>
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
        </FiringRangeProvider>
      </EquipmentProvider>
      {post ? (
        <CRTRenderer
          key={`post-${generation}-${gameConfig.ambientOcclusion}-${gameConfig.antiAliasing}`}
          sceneHeight={sceneHeight}
          sun={sky.sun}
        />
      ) : (
        <DirectRenderer />
      )}
    </>
  );
}
