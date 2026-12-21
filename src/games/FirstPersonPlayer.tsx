import { atriumSpawn } from "@/world/summit/layout";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { useMemo, useState } from "react";
import { useRangeSession } from "./firingRange/FiringRangeProvider";
import { gunRules } from "./firingRange/ballistics/projectiles";
import { SimulationBridge } from "@/engine/simulation/SimulationBridge";
import { basketballRules } from "./basketball/scoring";
import { useRangeRules } from "./firingRange/useRangeRules";
import { useGunBehavior } from "./firingRange/weapons/useGunBehavior";
import {
  PlayerController,
  type Spawn,
} from "@/gameplay/player/PlayerController";
import { useBasketballBehavior } from "./basketball/useBasketballBehavior";
import { useChallengeRules } from "./basketball/challenge/useChallengeRules";

/** Game-specific composition; the shared player knows no sport rules. */
export function FirstPersonPlayer({
  active,
  spawn,
  armStrength,
  controller: Controller = PlayerController,
}: {
  active: boolean;
  spawn?: Spawn;
  /** Relative handling strength. A typical player has strength 1. */
  armStrength?: number;
  controller?: typeof PlayerController;
}) {
  const { myId, getPlayers } = useGameSync();
  const [entry] = useState(
    () => spawn ?? atriumSpawn(myId, getPlayers().values()),
  );
  const range = useRangeSession();
  const modules = useMemo(() => [basketballRules, gunRules(range)], [range]);
  const challenge = useChallengeRules(active);
  const basketball = useBasketballBehavior(challenge.release);
  const gun = useGunBehavior(armStrength);
  const rangeRules = useRangeRules();
  return (
    <>
      <Controller
        spawn={entry}
        beforeInput={(now, player) => {
          rangeRules(now, player);
          return challenge.beforeInput(now, player);
        }}
        active={active}
        behaviors={{ basketball, gun }}
      />
      <SimulationBridge modules={modules} />
    </>
  );
}
