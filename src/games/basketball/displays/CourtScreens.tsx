import { useContext, useMemo, type RefObject } from "react";
import { useRapier } from "@react-three/rapier";
import {
  BALL_COUNT,
  SCREEN_THICKNESS,
  BOARD_WIDTH,
  COURT,
  HOOPS,
  RACK_CENTERS,
  RACK_HEIGHT,
  RACK_LINTEL,
  RACK_WIDTH,
} from "@/constants/basketball";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import {
  ChallengeContext,
  ROUND_SECONDS,
} from "@/games/basketball/challenge/challenge";
import { ChallengeMarkers } from "@/games/basketball/challenge/ChallengeMarkers";
import { useClaimEquipment } from "@/gameplay/equipment/useClaimEquipment";
import { placeOnRack } from "@/gameplay/equipment/racks";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { ControlScreen } from "@/gameplay/interactions/ControlScreen";
import css from "./CourtScreens.module.css";

const offset = (BOARD_WIDTH + RACK_WIDTH) / 2 + 0.24;
const centerY = (RACK_HEIGHT + RACK_LINTEL) / 2;

function drawCourt(ctx: CanvasRenderingContext2D) {
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#f6f6f6";
  ctx.lineJoin = "round";
  ctx.strokeRect(3, 3, 104, 62);
  ctx.strokeRect(3, 24, 16, 20);
  ctx.strokeRect(91, 24, 16, 20);
  ctx.beginPath();
  ctx.moveTo(55, 3);
  ctx.lineTo(55, 65);
  ctx.moveTo(67, 34);
  ctx.arc(55, 34, 12, 0, Math.PI * 2);
  ctx.stroke();
}

function rackIndicator(footer: HTMLElement, occupied: RefObject<number[]>) {
  const rack = footer.appendChild(document.createElement("div"));
  rack.className = css.slots;
  const count = footer.appendChild(document.createElement("span"));
  const slots = Array.from({ length: BALL_COUNT }, () =>
    rack.appendChild(document.createElement("i")),
  );
  let previous = -1;
  return () => {
    let mask = 0;
    for (let i = 0; i < BALL_COUNT; i++) {
      const slot = occupied.current[i];
      if (slot >= 0) mask |= 1 << slot;
    }
    if (mask !== previous) {
      previous = mask;
      let total = 0;
      slots.forEach((slot, i) => {
        const filled = !!(mask & (1 << i));
        if (filled) total++;
        slot.toggleAttribute("data-filled", filled);
      });
      count.textContent = `${total} of ${BALL_COUNT} balls racked`;
    }
  };
}

export function CourtScreens() {
  const { rapier } = useRapier();
  const game = useContext(ChallengeContext);
  const { remoteEntityStates } = useGameSync();
  const {
    bodyRefs,
    heldEntityRef,
    heldPropRef,
    screens,
    ownedEntityIds,
    entityGameData,
    rackSlots,
    lastThrowRef,
  } = useEquipment();
  const claim = useClaimEquipment();
  const panels = useMemo(() => {
    const blocked = () => !!heldPropRef.current || heldEntityRef.current >= 0;
    return HOOPS.map((hoop) => ({
      title: "Court controls",
      action: "Reset ball racks",
      confirmation: "Racks reset",
      drawIcon: drawCourt,
      footer: (element: HTMLElement) => rackIndicator(element, rackSlots),
      extraAction: game
        ? {
            label() {
              if (game.active) return "End challenge";
              if (blocked()) return "Free your hands to play";
              return `3-Point Challenge  ·  ${ROUND_SECONDS}s`;
            },
            run() {
              if (game.active) game.cancel();
              else if (!blocked()) game.begin(hoop);
              else return;
              screens.blur();
            },
          }
        : undefined,
    }));
  }, [game, heldEntityRef, heldPropRef, rackSlots, screens]);

  function reset() {
    // EquipmentSync has resolved ownership before this input tick. A stale
    // remote hold must not protect a ball we have since picked up and thrown.
    for (let id = 0; id < BALL_COUNT; id++) {
      const body = bodyRefs.current[id];
      if (!body || heldEntityRef.current === id || rackSlots.current[id] === id)
        continue;
      if (
        !ownedEntityIds.current.has(id) &&
        remoteEntityStates.current.get(id)?.held
      )
        continue;
      claim(id);
      entityGameData.current.delete(id);
      if (lastThrowRef.current.idx === id) lastThrowRef.current.idx = -1;
      placeOnRack(rapier, body, rackSlots.current, id, id);
    }
  }

  return (
    <>
      {game && <ChallengeMarkers game={game} />}
      {RACK_CENTERS.map((rack, side) => (
        <ControlScreen
          key={rack}
          position={[
            rack + Math.sign(COURT.x - rack) * offset,
            centerY,
            COURT.entryZ + SCREEN_THICKNESS / 2,
          ]}
          content={panels[side]}
          onReset={reset}
        />
      ))}
    </>
  );
}
