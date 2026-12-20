import { flushGlobalEffects, useThree } from "@react-three/fiber";
import { useRef, useLayoutEffect } from "react";
import { gameConfig } from "@/config";
import { MENU_FPS } from "@/constants/render";
import { FramePacer } from "@/graphics/pacing";

export function FrameDriver({
  playing,
  menuOpen,
}: {
  playing: boolean;
  menuOpen: boolean;
}) {
  const get = useThree((s) => s.get);
  // Rapier and InputTimeline survive menu and graphics changes. Their clock
  // must survive the pacing effect restarting, including visibility changes.
  const lastAdvance = useRef<number | null>(null);
  useLayoutEffect(() => {
    const { advance, clock } = get();
    const pacer = new FramePacer();
    let request: number;
    function tick(now: number) {
      request = requestAnimationFrame(tick);
      const { reduceBackground, frameLimit } = gameConfig;
      // The menu cap never changes the player's saved limit.
      let limit: number = frameLimit;
      if (reduceBackground && document.hidden) limit = 5;
      else if (menuOpen) limit = MENU_FPS;
      else if (reduceBackground && !playing) limit = 30;
      if (!pacer.due(now, limit)) return;
      flushGlobalEffects("before", now);
      // The rAF timestamp can predate input polling by several ticks when
      // the GPU is busy. Use the input clock for simulation. Pass long gaps
      // through so Rapier's clamp and InputTimeline's rebase stay in sync.
      const time = performance.now();
      const delta = (time - (lastAdvance.current ?? time)) / 1000;
      lastAdvance.current = time;
      advance(clock.elapsedTime + delta, false);
      flushGlobalEffects("after", now);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, menuOpen, get]);
  return null;
}
