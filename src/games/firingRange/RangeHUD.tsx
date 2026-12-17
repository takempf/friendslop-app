import { Panel } from "tk-design-system";
import styles from "@/components/HUD/StatusPanel.module.css";

export function RangeHUD() {
  return (
    <Panel
      id="range-hud"
      role="status"
      className={styles.range}
      style={{ display: "none" }}
    >
      <div id="range-hit" className={styles.hit} />
      <strong id="weapon-readout">FIRING RANGE</strong>
      <div id="range-status" />
      <div id="range-hints" className={styles.hint} />
    </Panel>
  );
}
