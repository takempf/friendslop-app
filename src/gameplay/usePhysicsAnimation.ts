import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useAfterPhysicsStep } from "@react-three/rapier";
import { MAX_PHYSICS_DELTA, PHYSICS_STEP } from "./frameOrder";

/** Rapier drives every solve. Draw just once per display frame, between
 * the last two completed poses, even if multiple steps ran. */
export function usePhysicsAnimation(
  solve: (dt: number) => boolean,
  draw: (alpha: number) => void,
) {
  const phase = useRef(0);
  const moving = useRef(false);
  const dirty = useRef(true);
  useAfterPhysicsStep(() => {
    phase.current -= PHYSICS_STEP;
    moving.current = solve(PHYSICS_STEP);
    if (moving.current) dirty.current = true;
  });
  useFrame((_, delta) => {
    // Match react-three-rapier's 0.5s hitch cap. Count only steps that
    // actually ran, so this clock cannot advance physics independently.
    phase.current = Math.max(
      0,
      Math.min(
        PHYSICS_STEP,
        phase.current + Math.min(delta, MAX_PHYSICS_DELTA),
      ),
    );
    if (!dirty.current) return;
    draw(moving.current ? phase.current / PHYSICS_STEP : 1);
    dirty.current = moving.current;
  });
}
