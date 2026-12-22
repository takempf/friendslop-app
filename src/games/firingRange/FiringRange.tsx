import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  RANGE_MODES,
  WAVE_SIZE,
  impactBay,
  impactPanels,
  inRange,
  RANGE,
} from "@/constants/range";
import { Targets } from "./targets/Targets";
import { DistanceMarkers } from "./targets/DistanceMarkers";
import { RoomContents } from "@/world/summit/RoomContents";
import { WorldSign } from "@/gameplay/interactions/WorldSign";
import { RANGE_STANDS } from "@/constants/weaponStands";
import { WeaponLabels } from "./weapons/WeaponLabels";
import { RangeConsole } from "./RangeControls";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { targetingSystem } from "@/engine/targeting/TargetingSystem";
import type { TargetProvider } from "@/engine/targeting/types";
import { useRangeSession } from "./FiringRangeProvider";
import { Guns } from "./weapons/Guns";
import type { Texture } from "three";
import { RangeEffects } from "./RangeEffects";
import {
  COUNTDOWN,
  formatTime,
  targetHitDistance,
  type Trial,
} from "./trials/trials";

function updateText(node: Element | null, text: string) {
  if (node && node.textContent !== text) node.textContent = text;
}

function updateTimer(
  clock: HTMLElement,
  trial: Trial | undefined,
  now: number,
  playerX: number,
) {
  if (
    !trial ||
    (trial.status !== "active" &&
      !(trial.status === "passed" && now < trial.end + 3))
  ) {
    if (!clock.hidden) clock.hidden = true;
    return;
  }
  if (clock.hidden) clock.hidden = false;
  const elapsed = now - trial.start;
  const mode = RANGE_MODES[trial.mode].name;
  const remaining = Math.ceil(trial.end - now);
  updateText(
    clock.children[0],
    trial.elapsed === undefined ? mode : mode + " clear",
  );
  if (trial.elapsed !== undefined) {
    updateText(clock.children[1], formatTime(trial.elapsed));
    updateText(
      clock.children[2],
      `Best ${formatTime(trial.bests[trial.mode]!)}`,
    );
  } else if (elapsed < 0) {
    updateText(
      clock.children[1],
      `Start in ${Math.min(COUNTDOWN, Math.ceil(-elapsed))}`,
    );
    updateText(
      clock.children[2],
      Math.abs(playerX - RANGE.x) > 0.5
        ? "Step to the center of the lane"
        : `${trial.damage.length} targets · ${trial.damage.length / WAVE_SIZE} waves`,
    );
  } else {
    updateText(clock.children[1], formatTime(elapsed));
    updateText(
      clock.children[2],
      `${trial.destroyed} / ${trial.damage.length} targets · ${trial.score} pts` +
        (remaining <= 10 ? ` · ${Math.max(0, remaining)} s left` : ""),
    );
  }
}

export function FiringRange({
  active,
  environment,
}: {
  active: boolean;
  environment: Texture;
}) {
  const range = useRangeSession();
  const { sync, myId, getPlayers } = useGameSync();
  const timer = useRef<HTMLElement | null>(null);
  useEffect(() => {
    range.attach(sync?.world ?? null, myId, sync?.myName ?? "Player");
    timer.current = document.getElementById("range-timer");
    return () => {
      range.attach(null, myId, "Player");
    };
  }, [sync, myId, range]);
  const provider = useMemo<TargetProvider>(
    () => ({
      kind: "shooting-target",
      isActive: (ctx) =>
        ctx.heldEquipmentKind === "gun" && inRange(ctx.cameraPosition),
      collect(_ctx, out, ray) {
        const now = range.now();
        for (const i of range.indices) {
          if (!range.canAimAt(i)) continue;
          const target = range.target(i, now);
          if (target.visible && Math.cos(target.angle) > 0.2)
            out.push({
              id: `range:target:${i}`,
              kind: "shooting-target",
              index: i,
              point: target.point,
              centerHitDistance: targetHitDistance(
                ray.origin,
                ray.direction,
                target,
              ),
            });
        }
      },
    }),
    [range],
  );
  useEffect(() => targetingSystem.registerProvider(provider), [provider]);
  useFrame(() => range.setConnected(getPlayers().keys()), -0.7);
  useFrame(({ camera }) => {
    if (timer.current)
      updateTimer(
        timer.current,
        inRange(camera.position) ? range.mine : undefined,
        range.now(),
        range.playerPosition.x,
      );
  });
  return (
    <>
      <RoomContents zone="range">
        <RangeConsole active={active} />
        <WeaponLabels stands={RANGE_STANDS} />
        <DistanceMarkers />
        {impactPanels.map((panel, i) => (
          <group
            key={panel.id}
            position={[impactBay.face - 0.006, 2.82, panel.z]}
            rotation={[0, -Math.PI / 2, 0]}
          >
            <WorldSign
              lines={[`0${i + 1}   /   ${panel.label}`]}
              width={impactBay.width}
              height={0.28}
              lettering
              accent="#fff6e6"
            />
          </group>
        ))}
        <Targets environment={environment} />
        <group position={[RANGE.x, 4.05, RANGE.firingLine + 0.106]}>
          <WorldSign
            lines={["CHALLENGES"]}
            width={3.06}
            height={0.43}
            lettering
            accent="#ffffff"
          />
        </group>
      </RoomContents>
      <Guns environment={environment} />
      <RangeEffects environment={environment} />
    </>
  );
}
