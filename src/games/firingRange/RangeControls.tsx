import { useMemo } from "react";
import { ControlScreen } from "@/gameplay/interactions/ControlScreen";
import { LAB } from "@/constants/lab";
import { RANGE_DESK, RANGE_MODES, RINGS, WAVE_SIZE } from "@/constants/range";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { PLATE_SCOPE } from "@/world/summit/plates";
import { useRangeSession } from "./FiringRangeProvider";
import { accuracy, formatTime, type Trial } from "./trials/trials";
import css from "./RangeControls.module.css";

function result(trial: Trial, now: number) {
  const name = RANGE_MODES[trial.mode].name;
  const status =
    trial.status === "active"
      ? now < trial.start
        ? "Get ready"
        : `${Math.max(0, Math.ceil(trial.end - now))} s left`
      : trial.elapsed !== undefined
        ? formatTime(trial.elapsed)
        : trial.reason;
  return `${name}   /   ${trial.destroyed} of ${trial.damage.length}   /   ${trial.score} pts   /   ${Math.round(accuracy(trial))}% hits   /   ${status}`;
}

// HTMLMesh uploads the whole panel on a DOM mutation. Keep the clock at
// one-second resolution here and leave split seconds to the shooter's HUD.
function write(element: Element, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

export function RangeConsole({ active }: { active: boolean }) {
  const range = useRangeSession();
  const { heldEntityRef, screens } = useEquipment();
  const content = useMemo(
    () => ({
      title: "Firing range",
      mount(root: HTMLElement, reset: () => void) {
        root.classList.add(css.console);
        root.innerHTML = `
          <header><canvas width="80" height="80"></canvas>Firing range
            <div><button type="button" tabindex="-1">Reset practice</button></div>
          </header>
          <div class="${css.score}"></div>
          <div class="${css.columns}">
            <span>MODE</span><span>TARGETS</span><span>LIMIT</span><span>BEST TIME</span>
          </div>
          ${RANGE_MODES.map(
            ({ name, targets, seconds }, i) => `
            <div class="${css.row}">
              <button type="button" tabindex="-1">
                <span><b>0${i + 1}</b>${name}</span><span>${targets.length}</span><span>${seconds} s</span><span>—</span><strong>Start</strong>
              </button>
            </div>`,
          ).join("")}
          <footer>
            <span>Base damage</span>
            ${RINGS.map(({ color, damage }, i) => `<span><i style="background:${color}"></i>${["Center", "Middle", "Edge"][i]}  ${damage}</span>`).join("")}
          </footer>`;
        const emblem = root.querySelector("canvas")!;
        const ctx = emblem.getContext("2d");
        if (!ctx) emblem.remove();
        else
          for (const ring of RINGS.toReversed()) {
            ctx.beginPath();
            ctx.arc(40, 40, ring.radius * 39, 0, 2 * Math.PI);
            ctx.fillStyle = ring.color;
            ctx.fill();
          }
        const score = root.querySelector("." + css.score)!;
        const [practice, ...buttons] = root.querySelectorAll("button");
        let resetUntil = 0;
        practice.onclick = () => {
          if (!active) return;
          if (range.run?.status === "active") range.stopTrial();
          else {
            reset();
            resetUntil = range.now() + 1.5;
          }
        };
        const weapon = () => EQUIPMENT[heldEntityRef.current]?.variant;
        buttons.forEach((button, i) => {
          button.onclick = () => {
            if (active && range.start(weapon(), i)) screens.blur();
          };
        });
        return () => {
          const now = range.now();
          const mine = range.mine;
          const current = range.lane ?? mine;
          const busy = range.lane && !range.run;
          const running = range.run?.status === "active";
          write(
            practice,
            running
              ? "End challenge"
              : now < resetUntil
                ? "Practice reset"
                : "Reset practice",
          );
          write(
            score,
            now < range.noticeUntil
              ? range.notice
              : current
                ? result(current, now)
                : weapon()
                  ? `Choose a mode   /   Clear each wave of ${WAVE_SIZE} targets`
                  : "Pick up a gun, then select a mode to start",
          );
          buttons.forEach((button, i) => {
            const best = mine?.bests[i];
            write(button.children[3], best == null ? "—" : formatTime(best));
            write(
              button.lastElementChild!,
              busy
                ? "In use"
                : running && mine?.mode === i
                  ? "Restart"
                  : "Start",
            );
          });
        };
      },
    }),
    [active, heldEntityRef, range, screens],
  );

  return (
    <ControlScreen
      position={RANGE_DESK}
      tilt={LAB.screenTilt}
      content={content}
      onReset={() => range.world?.reset(PLATE_SCOPE)}
    />
  );
}
