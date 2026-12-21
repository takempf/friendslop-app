import type { Module } from "@/engine/simulation/Simulation";
import type { RangeSession } from "@/games/firingRange/RangeSession";
import { Vector3 } from "three";
import { PLATE_SCOPE } from "@/world/summit/plates";
import { LAB_SCOPE } from "@/constants/lab";
import { LAB_GUNS } from "@/gameplay/equipment/equipment";
import { TARGETS } from "@/constants/range";
import { WEAPONS } from "@/gameplay/equipment/weapons";

export function gunRules(range: RangeSession): Module {
  const position = new Vector3();
  const epochs = new Map<number, string>();
  return {
    kind: "gun",
    step(e, room) {
      const lab = LAB_GUNS.some((gun) => gun.id === e.id);
      const previous = epochs.get(e.id);
      const epoch = room.epoch(lab ? LAB_SCOPE : PLATE_SCOPE);
      epochs.set(e.id, epoch);
      if (
        previous !== undefined &&
        previous !== epoch &&
        !e.held &&
        !e.data?.trialId
      ) {
        e.data = undefined;
        e.respawn = true;
        return;
      }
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
