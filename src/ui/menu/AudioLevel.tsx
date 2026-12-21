import { useImperativeHandle, useRef, type Ref } from "react";
import styles from "./Settings.module.css";

export interface AudioLevelHandle {
  setValue: (level: number) => void;
}

// Use TK's meter styles with direct DOM updates for the audio analyser.
// A changing level shouldn't render the menu or run a width transition per frame.
export function AudioLevel({
  label,
  ref,
}: {
  label: string;
  ref: Ref<AudioLevelHandle>;
}) {
  const meter = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  useImperativeHandle(ref, () => {
    return {
      setValue(level) {
        const percent = Math.round(Math.max(0, Math.min(level, 1)) * 100);
        if (percent === last.current || !meter.current || !fill.current) return;
        last.current = percent;
        meter.current.setAttribute("aria-valuenow", String(percent));
        fill.current.style.transform = `scaleX(${percent / 100})`;
      },
    };
  }, []);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={0}
      aria-valuemin={0}
      aria-valuemax={100}
      ref={meter}
      className="tk-meter"
    >
      <div className="tk-meter-track">
        <div ref={fill} className={`tk-meter-indicator ${styles.audioLevel}`} />
      </div>
    </div>
  );
}
