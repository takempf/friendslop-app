import { metrics } from "@/gameplay/metrics";
import { flushGlobalEffects, useThree } from "@react-three/fiber";
import { useEffectEvent, useRef, useLayoutEffect } from "react";
import { gameConfig } from "@/config";
import { MENU_FPS } from "@/constants/render";
import {
  AdaptiveResolution,
  effectiveTarget,
  FramePacer,
} from "@/engine/rendering/pacing";

export function FrameDriver({
  playing,
  menuOpen,
  minimum,
  maximum,
  initialHeight,
  onHeight,
}: {
  playing: boolean;
  menuOpen: boolean;
  minimum: number;
  maximum: number;
  initialHeight: number;
  onHeight: (height: number) => void;
}) {
  const get = useThree((s) => s.get);
  const startHeight = useEffectEvent(() => initialHeight);
  const refreshRate = useRef(60);
  // Rapier and InputTimeline survive menu and graphics changes. Their clock
  // must survive the pacing effect restarting, including visibility changes.
  const lastAdvance = useRef<number | null>(null);
  useLayoutEffect(() => {
    const { advance, clock } = get();
    const pacer = new FramePacer();
    const scale = new AdaptiveResolution();
    let lastRender = 0,
      previous = 0,
      request = 0;
    let height = startHeight();

    const intervals: number[] = [];
    function visibility() {
      previous = lastRender = 0;
      intervals.length = 0;
      scale.reset();
    }
    function tick(now: number) {
      request = requestAnimationFrame(tick);
      // Sample every browser refresh, including those skipped by the cap.
      if (previous && now > previous && !document.hidden) {
        intervals.push(now - previous);
        if (intervals.length === 60) {
          intervals.sort((a, b) => a - b);
          const rate = Math.max(
            30,
            Math.min(360, Math.round(1000 / intervals[6])),
          );
          // A busy scene may miss every other refresh. Keep the faster
          // observation from the menu rather than adopting a missed cadence.
          refreshRate.current = playing
            ? Math.max(rate, refreshRate.current)
            : rate;
          intervals.length = 0;
        }
      }
      previous = now;
      const { reduceBackground, frameLimit, resolutionMode, targetFps } =
        gameConfig;
      // The menu cap never changes the player's saved limit or auto target.
      let limit: number = frameLimit;
      if (reduceBackground && document.hidden) limit = 5;
      else if (menuOpen) limit = MENU_FPS;
      else if (reduceBackground && !playing) limit = 30;
      if (!pacer.due(now, limit)) return;
      const ms = lastRender ? now - lastRender : 0;
      lastRender = now;
      // Fiber's manual clock uses seconds. Global effects (stats, input and
      // diagnostics) expect the unmodified browser timestamp in milliseconds.
      metrics.frameTarget = effectiveTarget(
        targetFps,
        frameLimit,
        refreshRate.current,
      );
      flushGlobalEffects("before", now);
      // The rAF timestamp can predate input polling by several ticks when
      // the GPU is busy. Use the input clock for simulation. Pass long gaps
      // through so Rapier's clamp and InputTimeline's rebase stay in sync.
      const time = performance.now();
      const delta = (time - (lastAdvance.current ?? time)) / 1000;
      lastAdvance.current = time;
      advance(clock.elapsedTime + delta, false);
      flushGlobalEffects("after", now);
      if (
        playing &&
        !document.hidden &&
        resolutionMode === "auto" &&
        minimum < maximum
      ) {
        const next = scale.sample(
          ms,
          height,
          minimum,
          maximum,
          metrics.frameTarget,
        );
        if (next !== height) {
          height = next;
          onHeight(next);
        }
      }
    }
    document.addEventListener("visibilitychange", visibility);
    request = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      cancelAnimationFrame(request);
    };
  }, [playing, menuOpen, get, minimum, maximum, onHeight]);
  return null;
}
