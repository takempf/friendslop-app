import { atriumSpawn } from "@/level/layout";
import { useGameSync } from "@/sync/GameSyncProvider";
import { useMemo, useState } from "react";
import { useRangeSession } from "./firingRange/FiringRangeProvider";
import { gunRules } from "./firingRange/projectiles";
import { SimulationBridge } from "@/engine/SimulationBridge";
import { basketballRules } from "./basketball/scoring";
import { useRangeRules } from "./firingRange/useRangeRules";
import { useGunBehavior } from "./firingRange/useGunBehavior";
import {
  PlayerController,
  type Spawn,
} from "@/components/3d/PlayerController/PlayerController";
import { useBasketballBehavior } from "./basketball/useBasketballBehavior";

/** Game-specific composition; the shared player knows no sport rules. */
export function FirstPersonPlayer({
  active,
  spawn,
  controller: Controller = PlayerController,
}: {
  active: boolean;
  spawn?: Spawn;
  controller?: typeof PlayerController;
}) {
  const { myId, getPlayers } = useGameSync();
  const [entry] = useState(
    () => spawn ?? atriumSpawn(myId, getPlayers().values()),
  );
  const range = useRangeSession();
  const modules = useMemo(() => [basketballRules, gunRules(range)], [range]);
  const basketball = useBasketballBehavior();
  const gun = useGunBehavior();
  const beforeInput = useRangeRules();
  return (
    <>
      <Controller
        spawn={entry}
        beforeInput={beforeInput}
        active={active}
        behaviors={{ basketball, gun }}
      />
      <SimulationBridge modules={modules} />
    </>
  );
}
