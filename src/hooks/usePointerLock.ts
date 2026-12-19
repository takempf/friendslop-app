import { useState, useEffect, useRef } from "react";

export type PointerLockMode =
  "unlocked" | "unknown" | "unadjusted" | "fallback";

export function usePointerLock() {
  const [locked, setLocked] = useState(false);
  const request = useRef<{ mode: PointerLockMode }>({ mode: "unknown" });

  const setPointerLockOnElement = (targetElement: HTMLElement) => {
    // Touch-only browsers may have no pointer-lock API.
    if (typeof targetElement.requestPointerLock !== "function") return;
    // A promise can settle after a newer request. Keep its result attached
    // to its own attempt. Legacy void returns cannot confirm raw movement.
    const attempt: { mode: PointerLockMode } = { mode: "unknown" };
    request.current = attempt;
    const fallback = () => {
      attempt.mode = "fallback";
      return targetElement.requestPointerLock();
    };
    // Request pointer lock synchronously within the user gesture handler.
    // async/await would defer the fallback into a microtask, which Firefox
    // may reject as outside the user-activation context.
    try {
      const promise = targetElement.requestPointerLock({
        unadjustedMovement: true,
      });
      if (promise instanceof Promise) {
        promise.then(() => {
          attempt.mode = "unadjusted";
        }, fallback);
      }
    } catch (e) {
      console.log(e);
      fallback();
    }
  };

  useEffect(() => {
    const onChange = () => setLocked(!!document.pointerLockElement);
    document.addEventListener("pointerlockchange", onChange);
    return () => document.removeEventListener("pointerlockchange", onChange);
  }, []);

  return {
    locked,
    readLockMode: (): PointerLockMode =>
      document.pointerLockElement ? request.current.mode : "unlocked",
    setPointerLockOnElement,
  };
}
