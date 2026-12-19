import { inLab } from "@/constants/lab";
import { hint } from "@/input/preferences";
import { inputManager } from "@/input/useInput";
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
import { gunEnvironment } from "./gunModels";
import { RangeEffects } from "./RangeEffects";
import {
  accuracy,
  BULLSEYE_DAMAGE,
  BULLSEYE_POINTS,
  TARGET_HP,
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
                width={1.18}
                height={0.59}
                accent={["#d3a16e", "#c5d6e2", "#f7d55e"][i]}
              />
            </group>
            <WorldAction
              id={`range:start:${tier}`}
              position={[position[0] + 0.12, position[1], position[2]]}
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

export function FiringRange({ active }: { active: boolean }) {
  const range = useRangeSession();
  const [environment] = useState(gunEnvironment);
  useEffect(() => () => environment.dispose(), [environment]);
  const { sync, myId, getPlayers } = useGameSync();
  const { heldEntityRef, heldPropRef } = useEquipment();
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
        const now = range.now();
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
    if (!hud.current) return;
    const weapon = EQUIPMENT[heldEntityRef.current]?.variant;
    const lab = inLab(camera.position);
    const visible = lab || inRange(camera.position) || weapon;
    const display = visible ? "block" : "none";
    if (hud.current.style.display !== display)
      hud.current.style.display = display;
    if (!visible) return;
    const now = range.now();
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
    const device = inputManager.getActiveDevice();
    const use = hint("interact", device);
    if (!weapon && (heldPropRef.current || heldEntityRef.current >= 0)) {
      const toss =
        device === "keyboard" ? `${hint("fire", device)} toss · ` : "";
      updateText(
        document.getElementById("weapon-readout"),
        lab ? "03   /   PHYSICS LAB" : "02   /   FIRING RANGE",
      );
      updateText(
        hints.current,
        device === "touch"
          ? "Tap Use to drop · Hold Throw and release to lob"
          : `${use} drop · ${toss}Hold ${hint("chargeThrow", device)} and release to lob`,
      );
      updateText(
        status.current,
        lab ? "" : "Hit the white practice plates with a hard throw",
      );
      return;
    }
    if (lab) {
      if (!weapon)
        updateText(
          document.getElementById("weapon-readout"),
          "03   /   PHYSICS LAB",
        );
      let guide = `${use} pick up a gun or pull a prop`;
      if (weapon)
        guide = `${hint("fire", device)} fire · ${hint("reload", device)} reload · ${use} drop / reset`;
      updateText(hints.current, guide);
      updateText(
        status.current,
        "Shoot the timber supports or the brass pendulum",
      );
      return;
    }
    if (!weapon)
      updateText(
        document.getElementById("weapon-readout"),
        range.recoverUntil > now
          ? `RECOVER DRAGON FROM RACK · ${Math.ceil(range.recoverUntil - now)}s · ${use}`
          : `NO WEAPON · ${use} TO PICK UP`,
      );
    updateText(
      hints.current,
      weapon
        ? device === "touch"
          ? "Drag Fire to aim · Use for terminal"
          : `${hint("fire", device)} fire · ${hint("aim", device)} aim · ${hint("reload", device)} reload · ${hint("secondary", device)} function · ${use} terminal`
        : `${use} · Pick up a weapon or crate · Trial buttons are on the blue terminal`,
    );
    if (!status.current) return;
    const trial = range.winner;
    const mine = range.mine;
    if (trial) {
      const goal = TIERS[trial.tier];
      updateText(
        status.current,
        now < trial.start
          ? `${trial.name} · ${trial.tier.toUpperCase()} · START IN ${Math.ceil(trial.start - now)}`
          : trial.destroyed === TARGETS.length
            ? `RANGE CLEAR · ${trial.score} PTS · ${Math.round(accuracy(trial))}%`
            : `${trial.name} · ${Math.ceil(trial.end - now)}s · SCORE ${trial.score}/${goal.score} · ACC ${Math.round(accuracy(trial))}/${goal.accuracy}% · TARGETS ${trial.destroyed}/${goal.destroyed}`,
      );
    } else if (mine && mine.status !== "active") {
      updateText(
        status.current,
        `${mine.tier.toUpperCase()} ${mine.status.toUpperCase()} · ${mine.score} PTS · ${Math.round(accuracy(mine))}% · ${mine.destroyed} TARGETS${mine.reason ? ` · ${mine.reason}` : ""} · Select a trial to retry.`,
      );
    } else updateText(status.current, range.notice);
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
