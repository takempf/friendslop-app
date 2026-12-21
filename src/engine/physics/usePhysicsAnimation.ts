import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useAfterPhysicsStep } from "@react-three/rapier";
import { physicsRemainder, PHYSICS_STEP } from "./frameOrder";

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
    moving.current = solve(PHYSICS_STEP);
    if (moving.current) dirty.current = true;
  });
  useFrame((_, delta) => {
    phase.current = physicsRemainder(phase.current, delta);
    if (!dirty.current) return;
    draw(moving.current ? phase.current / PHYSICS_STEP : 1);
    dirty.current = moving.current;
  });
}
