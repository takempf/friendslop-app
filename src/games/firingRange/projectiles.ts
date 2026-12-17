import type { Module } from "@/engine/Simulation";
import type { RangeSession } from "./RangeSession";
import { Vector3 } from "three";
import { TARGETS } from "@/constants/range";
import { WEAPONS } from "./weapons";

export function gunRules(range: RangeSession): Module {
  const position = new Vector3();
  return {
    kind: "gun",
    step(e, room) {
      if (e.held) return;
      const { data } = e;
      e.respawn = e.position.y < -4;
      if (
        !data?.mine ||
        typeof data.armedAt !== "number" ||
        typeof data.expires !== "number"
      )
        return;
      const now = range.stepTime;
      const offset =
        typeof data.launcher === "number"
          ? room.offsetMs(data.launcher) / 1000
          : 0;
      if (now < data.armedAt + offset) return;
      position.copy(e.position);
      let detonate = now >= data.expires + offset;
      for (let i = 0; i < TARGETS.length && !detonate; i++) {
        const target = range.target(i, now);
        detonate =
          target.visible && target.point.distanceToSquared(position) < 9;
      }
      if (!detonate) return;
      range.explode(
        position,
        now,
        typeof data.trialId === "string" ? data.trialId : undefined,
        typeof data.mineId === "string" ? data.mineId : undefined,
      );
      e.data = { ammo: 0, reserve: data.reserve ?? WEAPONS.dragon.reserve };
      e.respawn = true;
    },
  };
}
