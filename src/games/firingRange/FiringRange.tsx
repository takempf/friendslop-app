import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  LANE_TARGETS,
  impactBay,
  impactPanels,
  inRange,
  LANES,
  RANGE,
  TARGETS,
} from "@/constants/range";
import { Targets } from "./targets/Targets";
import { DistanceMarkers } from "./targets/DistanceMarkers";
import { RoomContents } from "@/world/summit/RoomContents";
import { WorldSign } from "@/gameplay/interactions/WorldSign";
import { RANGE_STANDS } from "@/constants/weaponStands";
import { WeaponLabels } from "./weapons/WeaponLabels";
import { LaneButton, RangeConsole } from "./RangeControls";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { targetingSystem } from "@/engine/targeting/TargetingSystem";
import type { TargetProvider } from "@/engine/targeting/types";
import { useRangeSession } from "./FiringRangeProvider";
import { Guns } from "./weapons/Guns";
import type { Texture } from "three";
import { RangeEffects } from "./RangeEffects";
import {
  accuracy,
  COUNTDOWN,
  formatTime,
  targetHitDistance,
  type Trial,
} from "./trials/trials";
import { WEAPONS } from "@/gameplay/equipment/weapons";

// The readout is a live region. Retain its text nodes between visible changes.
function updateText(node: Element | null, text: string) {
  if (node && node.textContent !== text) node.textContent = text;
}

function updateTimer(
  clock: HTMLElement,
  trial: Trial | undefined,
  now: number,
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
  const lane = `Lane 0${trial.lane + 1}`;
  const remaining = Math.ceil(trial.end - now);
  updateText(
    clock.children[0],
    trial.elapsed === undefined ? lane : lane + " clear",
  );
  if (trial.elapsed !== undefined) {
    updateText(clock.children[1], formatTime(trial.elapsed));
    updateText(
      clock.children[2],
      `Best ${formatTime(trial.bests[trial.lane]!)}`,
    );
  } else if (elapsed < 0) {
    updateText(
      clock.children[1],
      `Start in ${Math.min(COUNTDOWN, Math.ceil(-elapsed))}`,
    );
    updateText(clock.children[2], "Clear both targets");
  } else {
    updateText(clock.children[1], formatTime(elapsed));
    updateText(
      clock.children[2],
      `${trial.destroyed} / ${LANE_TARGETS[trial.lane].length} targets` +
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
  const { heldEntityRef } = useEquipment();
  const hud = useRef<HTMLElement | null>(null);
  const readout = useRef<HTMLElement | null>(null);
  const timer = useRef<HTMLElement | null>(null);
  const status = useRef<HTMLElement | null>(null);
  useEffect(() => {
    range.attach(sync?.world ?? null, myId, sync?.myName ?? "Player");
    hud.current = document.getElementById("range-hud");
    readout.current = document.getElementById("weapon-readout");
    timer.current = document.getElementById("range-timer");
    status.current = document.getElementById("range-status");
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
        for (const i of TARGETS.keys()) {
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
    if (!hud.current) return;
    const weapon = EQUIPMENT[heldEntityRef.current]?.variant;
    const here = inRange(camera.position);
    const now = range.now();
    // A held gun writes its own ammunition readout.
    if (!weapon)
      updateText(
        readout.current,
        here && range.recoverUntil > now
          ? `Recover ${WEAPONS.dragon.name} from rack · ${Math.ceil(range.recoverUntil - now)}s`
          : "",
      );
    const mine = range.mine;
    if (timer.current) updateTimer(timer.current, here ? mine : undefined, now);
    let text = "";
    if (here && now < range.noticeUntil) text = range.notice;
    else if (
      here &&
      mine &&
      mine.status !== "active" &&
      (weapon || now < mine.end)
    ) {
      text =
        mine.elapsed !== undefined
          ? `Lane 0${mine.lane + 1} clear · ${formatTime(mine.elapsed)} · ${Math.round(accuracy(mine))}% accuracy`
          : mine.reason;
    }
    updateText(status.current, text);
    const visible = !!(text || readout.current?.textContent);
    const display = visible ? "block" : "none";
    if (hud.current.style.display !== display)
      hud.current.style.display = display;
    if (!visible) return;
    const hit = document.getElementById("range-hit");
    if (hit) {
      const opacity = now < range.lastHitUntil ? "1" : "0";
      if (hit.style.opacity !== opacity) hit.style.opacity = opacity;
      updateText(
        hit,
        (range.lastHitBroke ? "BREAK" : "HIT") +
          (range.lastHitPoints ? " +" + range.lastHitPoints : ""),
      );
    }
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
        <Targets />
        {LANES.map((x, i) => (
          <group key={i}>
            <LaneButton lane={i} active={active} />
            <group position={[x, 4.05, RANGE.firingLine + 0.106]}>
              <WorldSign
                lines={[
                  `0${i + 1}   /   ${TARGETS[i].distance} m + ${TARGETS[i + LANES.length].distance} m`,
                ]}
                width={3.06}
                height={0.43}
                lettering
                accent="#ffffff"
              />
            </group>
          </group>
        ))}
      </RoomContents>
      <Guns environment={environment} />
      <RangeEffects environment={environment} />
    </>
  );
}
