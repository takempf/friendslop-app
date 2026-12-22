import { useEffect, useMemo } from "react";
import { SCREEN_THICKNESS } from "@/constants/basketball";
import { useInput } from "@/engine/input/useInput";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { ControlScreen } from "@/gameplay/interactions/ControlScreen";
import { gates } from "../fixtures/fixtures";
import type { Zone } from "../layout";
import { createLightDisplay } from "./lightDisplay";
import type { RoomLight } from "./roomLights";

const labels = {
  court: "Court",
  range: "Range",
  lab: "Physics lab",
  atrium: "Atrium",
};

// Stand inside the room facing its door. The right jamb carries the switch.
// The atrium uses the opposite side of the lab partition.
function placement(zone: Zone) {
  const gate = gates[zone === "atrium" ? "lab" : zone];
  const [x, , z] = gate.center;
  const yaw = zone === "atrium" ? gate.yaw : gate.yaw - Math.PI;
  const across = gate.width / 2 + 0.58;
  const depth = (gate.depth + SCREEN_THICKNESS) / 2;
  const position: [number, number, number] = [
    x + Math.cos(yaw) * across + Math.sin(yaw) * depth,
    1.53,
    z - Math.sin(yaw) * across + Math.cos(yaw) * depth,
  ];
  return { position, yaw };
}

export function LightPanel({ zone, light }: { zone: Zone; light: RoomLight }) {
  const input = useInput();
  const world = useGameSync().sync?.world;
  const scope = "room-light:v1:" + zone;
  useEffect(() => {
    if (!world) return;
    function read() {
      const record = world?.records(scope).get(0);
      if (record) light.receive(record);
    }
    read();
    return world.subscribe(read, scope);
  }, [light, scope, world]);
  const content = useMemo(
    () => ({
      title: labels[zone] + " lights",
      createDisplay: () =>
        createLightDisplay(
          labels[zone],
          light,
          (action) => input.getFrame().buttons[action],
          (settings) => world?.setRecord(scope, 0, settings),
        ),
    }),
    [input, light, scope, world, zone],
  );
  return (
    <ControlScreen {...placement(zone)} size="compact" content={content} />
  );
}
