import { hint } from "@/input/preferences";
import { inputManager } from "@/input/useInput";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CONSOLE_X,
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
import { RangeEffects } from "./RangeEffects";
import {
  accuracy,
  RANGE_SCOPE,
  TIERS,
  type Trial,
  isTrial,
  type Tier,
} from "./trials";
import { WEAPONS } from "./weapons";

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
    "PRACTICE   /   ONE HIT TO BREAK",
    "TRIAL   /   FOUR HITS PER TARGET",
    "OUTER 1   /   BLUE 2   /   WHITE 5   /   BULL 10",
    ...rows.map(
      (t) =>
        `${t.name.slice(0, 10)} ${WEAPONS[t.weapon].name} ${t.score} ${Math.round(accuracy(t))}% ${t.status.toUpperCase()}`,
    ),
  ];
  return (
    <>
      <group
        position={[CONSOLE_X, 2.77, CONSOLE_WALL - 0.55]}
        rotation={[0, Math.PI, 0]}
      >
        <WorldSign lines={lines} width={4.8} height={1.95} accent="#6edce5" />
      </group>
      {(["bronze", "silver", "gold"] as Tier[]).map((tier, i) => {
        const position = trialButton(i);
        const goal = TIERS[tier];
        return (
          <group key={tier}>
            <group position={position} rotation={[0, Math.PI, 0]}>
              <WorldSign
                lines={[
                  tier.toUpperCase(),
                  `${goal.seconds}s / ${goal.score} PTS`,
                  `${goal.accuracy}% / ${goal.destroyed} TARGETS`,
                ]}
                width={1.18}
                height={0.59}
                accent={["#d3a16e", "#c5d6e2", "#f7d55e"][i]}
              />
            </group>
            <WorldAction
              id={`range:start:${tier}`}
              position={[position[0], position[1], position[2] - 0.12]}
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
export function FiringRange({ active }: { active: boolean }) {
  const range = useRangeSession();
  const { sync, myId, getPlayers } = useGameSync();
  const { heldEntityRef } = useEquipment();
  const hud = useRef<HTMLElement | null>(null);
  const status = useRef<HTMLElement | null>(null);
  const hints = useRef<HTMLElement | null>(null);
  useEffect(() => {
    range.attach(sync?.world ?? null, myId, sync?.myName ?? "Player");
    hud.current = document.getElementById("range-hud");
    status.current = document.getElementById("range-status");
    hints.current = document.getElementById("range-hints");
    return () => {
      range.attach(null, myId, "Player");
    };
  }, [sync, myId, range]);
  const provider = useMemo<TargetProvider>(
    () => ({
      kind: "shooting-target",
      isActive: (ctx) =>
        ctx.heldEquipmentKind === "gun" && inRange(ctx.cameraPosition),
      collect(_ctx, out) {
        const now = Date.now() / 1000;
        for (const i of TARGETS.keys()) {
          const target = range.target(i, now);
          if (target.visible && Math.cos(target.angle) > 0.2)
            out.push({
              id: `range:target:${i}`,
              kind: "shooting-target",
              index: i,
              point: target.point,
            });
        }
      },
    }),
    [range],
  );
  useEffect(() => targetingSystem.registerProvider(provider), [provider]);
  useFrame(() => range.setConnected(getPlayers().keys()), -0.7);
  useFrame(({ camera }) => {
    const now = Date.now() / 1000;
    const weapon = EQUIPMENT[heldEntityRef.current]?.variant;
    if (hud.current)
      hud.current.style.display =
        inRange(camera.position) || weapon ? "block" : "none";
    const hit = document.getElementById("range-hit");
    if (hit) {
      hit.style.opacity = now < range.lastHitUntil ? "1" : "0";
      hit.textContent =
        (range.lastHitBroke ? "BREAK" : "HIT") +
        (range.lastHitPoints ? " +" + range.lastHitPoints : "");
    }
    const device = inputManager.getActiveDevice();
    const use = hint("interact", device);
    const readout = document.getElementById("weapon-readout");
    if (readout && !weapon)
      readout.textContent = `NO WEAPON · ${use} TO PICK UP`;
    if (hints.current)
      hints.current.textContent = weapon
        ? device === "touch"
          ? "Drag Fire to aim · Use for terminal"
          : `${hint("fire", device)} fire · ${hint("aim", device)} aim · ${hint("reload", device)} reload · ${hint("secondary", device)} function · ${use} terminal`
        : `${use} · Pick up a weapon · Trial buttons are on the blue terminal`;
    if (!weapon && range.recoverUntil > now && readout)
      readout.textContent = `RECOVER DRAGON FROM RACK · ${Math.ceil(range.recoverUntil - now)}s · ${use}`;
    if (!status.current) return;
    const trial = range.winner;
    const mine = range.mine;
    if (trial) {
      const goal = TIERS[trial.tier];
      status.current.textContent =
        now < trial.start
          ? `${trial.name} · ${trial.tier.toUpperCase()} · START IN ${Math.ceil(trial.start - now)}`
          : trial.destroyed === TARGETS.length
            ? `RANGE CLEAR · ${trial.score} PTS · ${Math.round(accuracy(trial))}%`
            : `${trial.name} · ${Math.ceil(trial.end - now)}s · SCORE ${trial.score}/${goal.score} · ACC ${Math.round(accuracy(trial))}/${goal.accuracy}% · TARGETS ${trial.destroyed}/${goal.destroyed}`;
    } else if (mine && mine.status !== "active") {
      status.current.textContent = `${mine.tier.toUpperCase()} ${mine.status.toUpperCase()} · ${mine.score} PTS · ${Math.round(accuracy(mine))}% · ${mine.destroyed} TARGETS${mine.reason ? ` · ${mine.reason}` : ""} · Select a trial to retry.`;
    } else status.current.textContent = range.notice;
  });
  return (
    <group>
      <Console active={active} />
      <Targets />
      {LANES.map((z, i) => (
        <group key={i}>
          <group
            position={[RANGE.rackX + 0.93, 0.504, z]}
            rotation={[0, Math.PI / 2, 0]}
          >
            <WorldSign
              lines={[
                WEAPONS[(["falcon9", "dragon", "cmp150"] as const)[i]].name,
              ]}
              width={0.85}
              height={0.27}
              accent="#8ebcff"
            />
          </group>
          <group
            position={[RANGE.firingLine + 0.33, 3.5, z]}
            rotation={[0, Math.PI / 2, 0]}
          >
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
      {[-18, -32, -46].map((x) => (
        <pointLight
          key={x}
          position={[x, 5.65, RANGE.z]}
          intensity={46}
          distance={18}
          color="#c5d9ff"
        />
      ))}
      <Guns />
      <RangeEffects />
    </group>
  );
}
