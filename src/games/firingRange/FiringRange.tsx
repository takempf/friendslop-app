import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CONSOLE_Z,
  CONSOLE_WALL,
  trialButton,
  inRange,
  LANES,
  RANGE,
  TARGETS,
} from "@/constants/range";
import { Targets } from "./Targets";
import { WorldSign } from "@/gameplay/WorldSign";
import { WorldAction } from "@/gameplay/WorldAction";
import { useEquipment } from "@/gameplay/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment";
import { useGameSync } from "@/sync/GameSyncProvider";
import { targetingSystem } from "@/targeting/TargetingSystem";
import type { TargetProvider } from "@/targeting/types";
import { useRangeSession } from "./FiringRangeProvider";
import { Guns } from "./Guns";
import type { Texture } from "three";
import { RangeEffects } from "./RangeEffects";
import {
  accuracy,
  BULLSEYE_DAMAGE,
  BULLSEYE_POINTS,
  TARGET_HP,
  RANGE_SCOPE,
  targetHitDistance,
  TIERS,
  type Trial,
  isTrial,
  type Tier,
} from "./trials";
import { WEAPONS } from "./weapons";

const trialPanel = { width: 1.18, height: 0.59 };

function Console({ active }: { active: boolean }) {
  const range = useRangeSession();
  const { heldEntityRef } = useEquipment();
  const { sync } = useGameSync();
  const [, refresh] = useState(0);
  useEffect(
    () => sync?.world.subscribe(() => refresh((n) => n + 1), RANGE_SCOPE),
    [sync],
  );
  const rows = [...(sync?.world.records<Trial>(RANGE_SCOPE).values() ?? [])]
    .filter(isTrial)
    .sort((a, b) => b.start - a.start)
    .slice(0, 4);
  const lines = [
    "SUMMIT   /   RANGE TRIALS",
    "PICK UP A WEAPON AND SELECT A TIER",
    `${TARGET_HP} HP PER TARGET   /   BULLSEYE ${BULLSEYE_DAMAGE}× DAMAGE`,
    `OUTER 1   /   BLUE 2   /   WHITE 5   /   BULL ${BULLSEYE_POINTS}`,
    ...rows.map(
      (t) =>
        `${t.name.slice(0, 10)} ${WEAPONS[t.weapon].name} ${t.score} ${Math.round(accuracy(t))}% ${t.status.toUpperCase()}`,
    ),
  ];
  return (
    <>
      <group
        position={[CONSOLE_WALL + 0.5, 2.77, CONSOLE_Z]}
        rotation={[0, Math.PI / 2, 0]}
      >
        <WorldSign lines={lines} width={4.8} height={1.95} accent="#6edce5" />
      </group>
      {(["bronze", "silver", "gold"] as Tier[]).map((tier, i) => {
        const position = trialButton(i);
        const goal = TIERS[tier];
        return (
          <group key={tier}>
            <group position={position} rotation={[0, Math.PI / 2, 0]}>
              <WorldSign
                lines={[
                  tier.toUpperCase(),
                  `${goal.seconds}s / ${goal.score} PTS`,
                  `${goal.accuracy}% / ${goal.destroyed} TARGETS`,
                ]}
                {...trialPanel}
                accent={["#d3a16e", "#c5d6e2", "#f7d55e"][i]}
              />
            </group>
            <WorldAction
              id={`range:start:${tier}`}
              position={[position[0] + 0.12, position[1], position[2]]}
              panel={{ ...trialPanel, x: position[0] }}
              allowWhileHolding
              onInteract={() =>
                active &&
                range.start(EQUIPMENT[heldEntityRef.current]?.variant, tier)
              }
            />
          </group>
        );
      })}
    </>
  );
}

// The readout is a live region. Retain its text nodes between visible changes.
function updateText(node: HTMLElement | null, text: string) {
  if (node && node.textContent !== text) node.textContent = text;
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
  const status = useRef<HTMLElement | null>(null);
  useEffect(() => {
    range.attach(sync?.world ?? null, myId, sync?.myName ?? "Player");
    hud.current = document.getElementById("range-hud");
    readout.current = document.getElementById("weapon-readout");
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
  // Rooms explain themselves with wall signs. The panel carries only live
  // weapon and trial state. Control hints live in the pause menu.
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
    const trial = range.winner;
    const mine = range.mine;
    let text = "";
    if (here && trial) {
      const goal = TIERS[trial.tier];
      text =
        now < trial.start
          ? `${trial.name} · ${trial.tier.toUpperCase()} · START IN ${Math.ceil(trial.start - now)}`
          : trial.destroyed === TARGETS.length
            ? `RANGE CLEAR · ${trial.score} PTS · ${Math.round(accuracy(trial))}%`
            : `${trial.name} · ${Math.ceil(trial.end - now)}s · SCORE ${trial.score}/${goal.score} · ACC ${Math.round(accuracy(trial))}/${goal.accuracy}% · TARGETS ${trial.destroyed}/${goal.destroyed}`;
    } else if (here && now < range.noticeUntil) text = range.notice;
    // The last result stays with the shooter. The console keeps the history.
    else if (here && weapon && mine && mine.status !== "active")
      text = `${mine.tier.toUpperCase()} ${mine.status.toUpperCase()} · ${mine.score} PTS · ${Math.round(accuracy(mine))}% · ${mine.destroyed} TARGETS${mine.reason ? ` · ${mine.reason}` : ""}`;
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
    <group>
      <Console active={active} />
      <Targets />
      {LANES.map((x, i) => (
        <group key={i}>
          <group position={[x + RANGE.rackOffset, 0.504, RANGE.rackZ + 0.53]}>
            <WorldSign
              lines={[
                WEAPONS[(["falcon9", "dragon", "cmp150"] as const)[i]].name,
              ]}
              width={0.85}
              height={0.27}
              accent="#8ebcff"
            />
          </group>
          <group position={[x, 4.05, RANGE.firingLine + 0.106]}>
            <WorldSign
              lines={[
                `0${i + 1}     /     ${TARGETS[i].distance} M    +    ${TARGETS[i + LANES.length].distance} M`,
              ]}
              width={2.62}
              height={0.43}
              accent="#8ebcff"
            />
          </group>
        </group>
      ))}
      <Guns environment={environment} />
      <RangeEffects environment={environment} />
    </group>
  );
}
