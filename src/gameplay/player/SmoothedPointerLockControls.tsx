import { useRef } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameConfig } from "@/config";
import type { WorldScreens } from "@/gameplay/interactions/WorldScreens";
import { LOOK_PRIORITY } from "@/engine/physics/frameOrder";
import { useInput } from "@/engine/input/useInput";
import {
  aimCursor,
  updateAimCursor,
  MANUAL_AIM_LOOK_SCALE,
} from "@/engine/input/aimCursor";

interface Props {
  active: boolean;
  screens: WorldScreens;
}

const PI_2 = Math.PI / 2;

export function SmoothedPointerLockControls({ active, screens }: Props): null {
  const { camera } = useThree();
  const input = useInput();

  // Reusable Euler instance
  const euler = useRef(new THREE.Euler(0, 0, 0, "YXZ"));

  const lean = useRef(0);

  // InputTicker has already sampled all sources. Apply look before locomotion.
  useFrame((_, delta): void => {
    const frame = input.getFrame();

    screens.restore(camera, active);
    if (screens.focused) {
      aimCursor.active = false;
      aimCursor.x = aimCursor.y = 0;
      screens.move(frame);
      return;
    }
    updateAimCursor(aimCursor, frame);

    if (!active) return;
    // Apply roll with this frame's look so a strafe can't leave another
    // camera update pending after the menu opens.
    const targetLean = gameConfig.reduceCameraMotion ? 0 : -frame.moveX * 0.035;
    const remaining = (lean.current - targetLean) * 0.9 ** (60 * delta);
    const leanAngle =
      Math.abs(remaining) < 1e-6 ? targetLean : targetLean + remaining;
    if (
      frame.lookYaw === 0 &&
      frame.lookPitch === 0 &&
      leanAngle === lean.current
    )
      return;

    euler.current.setFromQuaternion(camera.quaternion);

    const lookScale = aimCursor.active ? MANUAL_AIM_LOOK_SCALE : 1.0;

    euler.current.y += frame.lookYaw * lookScale;
    euler.current.x += frame.lookPitch * lookScale;

    // Clamp pitch to prevent looking past straight up/down
    euler.current.x = Math.max(-PI_2, Math.min(PI_2, euler.current.x));

    // Apply camera lean (roll) from strafing
    euler.current.z = leanAngle;
    lean.current = leanAngle;

    camera.quaternion.setFromEuler(euler.current);
  }, LOOK_PRIORITY);

  return null;
}
