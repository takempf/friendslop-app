import { useEffect, useMemo } from "react";
import { windowScreenPosition } from "@/constants/basketball";
import { useInput } from "@/engine/input/useInput";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { ControlScreen } from "@/gameplay/interactions/ControlScreen";
import type { DayClock } from "@/world/environment/sky/DayClock";
import { createTimeDisplay } from "./timeDisplay";

const scope = "time-of-day";

export function TimeScreen({ clock }: { clock: DayClock }) {
  const input = useInput();
  const world = useGameSync().sync?.world;
  useEffect(() => {
    if (!world) return;
    // One room-wide setting, including for players who arrive later.
    function read() {
      const record = world?.records(scope).get(0);
      if (record) clock.receive(record);
    }
    read();
    return world.subscribe(read, scope);
  }, [clock, world]);
  const content = useMemo(
    () => ({
      title: "Time of day",
      createDisplay: () =>
        createTimeDisplay(
          clock,
          (action) => input.getFrame().buttons[action],
          (minutes) => {
            const change = clock.seek(minutes);
            world?.setRecord(scope, 0, change);
          },
        ),
    }),
    [clock, input, world],
  );
  return (
    <ControlScreen
      position={windowScreenPosition("right")}
      yaw={Math.PI}
      content={content}
    />
  );
}
