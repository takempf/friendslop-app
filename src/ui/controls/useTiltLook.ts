import { useEffect, useState } from "react";
import { touchSource } from "@/engine/input/sources/TouchSource";

type MotionAccess = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<PermissionState>;
};
type Status = "on" | "off" | "asking" | "denied" | "unavailable";

export type TiltControl = ReturnType<typeof useTiltLook>;

// The game owns the choice across pauses, but only active touch gameplay
// subscribes to sensors. Re-opening the menu never asks for permission.
export function useTiltLook(active: boolean) {
  const motion = window.DeviceMotionEvent as MotionAccess | undefined;
  const supported = !!motion && window.isSecureContext !== false;
  const [status, setStatus] = useState<Status>("off");
  useEffect(() => {
    if (!active || status !== "on") return;
    const tilt = touchSource.tilt;
    tilt.reset();
    // A browser may expose the interface without a working accelerometer.
    let waiting = true;
    const timer = window.setTimeout(() => setStatus("unavailable"), 2500);
    const read = (event: DeviceMotionEvent) => {
      const rotation =
        window.screen.orientation?.angle ?? window.orientation ?? 0;
      if (tilt.read(event.accelerationIncludingGravity, rotation) && waiting) {
        waiting = false;
        window.clearTimeout(timer);
      }
    };
    window.addEventListener("devicemotion", read);
    return () => {
      window.removeEventListener("devicemotion", read);
      window.clearTimeout(timer);
      tilt.reset();
    };
  }, [active, status]);

  async function toggle() {
    if (status === "on") return setStatus("off");
    if (!supported) return setStatus("unavailable");
    try {
      // Safari requires the request to originate in this tap.
      if (motion.requestPermission) {
        setStatus("asking");
        if ((await motion.requestPermission()) !== "granted")
          return setStatus("denied");
      }
      setStatus("on");
    } catch {
      setStatus("denied");
    }
  }
  return { status, supported, toggle, center: () => touchSource.tilt.reset() };
}
