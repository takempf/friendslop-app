import { useEffect, useMemo } from "react";
import { windowScreenPosition } from "@/constants/basketball";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { ControlScreen } from "@/gameplay/interactions/ControlScreen";
import type { Weather } from "@/world/environment/weather/Weather";
import { createWeatherDisplay } from "./weatherDisplay";

const scope = "weather";
export function WeatherScreen({ weather }: { weather: Weather }) {
  const world = useGameSync().sync?.world;
  useEffect(() => {
    if (!world) return;
    function read() {
      const record = world?.records(scope).get(0);
      if (record) weather.receive(record);
    }
    read();
    return world.subscribe(read, scope);
  }, [weather, world]);
  const content = useMemo(
    () => ({
      title: "Weather",
      createDisplay: () =>
        createWeatherDisplay(weather, (mode) => {
          if (mode === weather.mode) return;
          const change = weather.select(mode);
          world?.setRecord(scope, 0, change);
        }),
    }),
    [weather, world],
  );
  return (
    <ControlScreen
      position={windowScreenPosition("left")}
      yaw={Math.PI}
      content={content}
    />
  );
}
