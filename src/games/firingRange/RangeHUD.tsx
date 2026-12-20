import { Panel } from "tk-design-system";
import styles from "@/components/HUD/StatusPanel.module.css";
import { TARGETS } from "@/constants/range";
import { TARGET_HP } from "./trials";

export function RangeHUD() {
  return (
    <>
      <div id="range-health" className={styles.targetHealth} hidden>
        {TARGETS.map(({ plateId, distance }) => (
          <div
            key={plateId}
            role="meter"
            aria-label={`${distance} m target health`}
            aria-valuemin={0}
            aria-valuemax={TARGET_HP}
            aria-valuenow={TARGET_HP}
            hidden
          >
            <span />
          </div>
        ))}
      </div>
      <div id="range-timer" role="timer" className={styles.timer} hidden>
        <span />
        <strong />
        <span />
      </div>
      <Panel
        id="range-hud"
        role="status"
        className={styles.range}
        style={{ display: "none" }}
      >
        <div id="range-hit" className={styles.hit} />
        <strong id="weapon-readout" />
        <div id="range-status" />
      </Panel>
    </>
  );
}
