import { useRapier } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Vector3 } from "three";
import { COURT } from "@/constants/basketball";
import { inLab } from "@/constants/lab";
import { inRange } from "@/constants/range";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { audioManager } from "./AudioManager";

// Bind the live collision scene only while the facility is mounted.
export function WorldAudio() {
  const { world, rapier } = useRapier();
  const last = useRef(-Infinity);
  useFrame(({ camera, clock }) => {
    if (clock.elapsedTime - last.current < 0.05) return;
    last.current = clock.elapsedTime;
    audioManager.updateListener(
      camera.position.toArray(),
      new Vector3(0, 0, -1).applyQuaternion(camera.quaternion).toArray(),
      new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).toArray(),
    );
  });
  useEffect(() => {
    const ray = new rapier.Ray(new Vector3(), new Vector3());
    return audioManager.bindWorld({
      zoneAt([x, , z]) {
        if (inRange({ x, z })) return "range";
        if (inLab({ x, z })) return "lab";
        return z >= COURT.entryZ ? "court" : "atrium";
      },
      blocked([x, y, z], [sx, sy, sz]) {
        const distance = Math.hypot(sx - x, sy - y, sz - z);
        ray.origin.x = x;
        ray.origin.y = y;
        ray.origin.z = z;
        ray.dir.x = (sx - x) / distance;
        ray.dir.y = (sy - y) / distance;
        ray.dir.z = (sz - z) / distance;
        // Stop just short of the emitting surface (e.g. a wall impact).
        return (
          world.castRay(
            ray,
            distance - 0.04,
            false,
            undefined,
            GROUND_RAY_COLLISION_GROUPS,
          ) !== null
        );
      },
    });
  }, [world, rapier]);
  return null;
}
