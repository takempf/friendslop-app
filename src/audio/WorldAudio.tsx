import { useAfterPhysicsStep, useRapier } from "@react-three/rapier";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { Vector3 } from "three";
import { COURT } from "@/constants/basketball";
import { inLab } from "@/constants/lab";
import { inRange } from "@/constants/range";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { audioManager } from "./AudioManager";
import { CollisionSounds, isBump } from "./CollisionSounds";
import { PHYSICS_STEP } from "@/gameplay/frameOrder";
import { useGameSync } from "@/sync/GameSyncProvider";

const gunContacts = "gun-contacts:v1";

// Bind the live collision scene only while the facility is mounted.
export function WorldAudio() {
  const { world, rapier } = useRapier();
  const camera = useThree((state) => state.camera);
  const { sync, myId } = useGameSync();
  const sequence = useRef(0);
  const [contacts] = useState(() => new CollisionSounds());
  useAfterPhysicsStep(() => {
    contacts.step(
      world,
      camera.position,
      PHYSICS_STEP,
      (at, clip, gain, pitch, gun) => {
        // Props simulate on every peer. Loose guns are dynamic only for the
        // owner, so forward just their impacts via the expiring cue channel.
        if (gun && sync)
          sync.world.emit(gunContacts, {
            id: `${Date.now()}:${++sequence.current}`,
            owner: myId,
            time: Date.now() / 1000,
            at,
            clip,
            gain,
            pitch,
          });
        else audioManager.playBump(at, clip, gain, pitch);
      },
    );
  });
  useEffect(
    () =>
      sync?.world.listen(gunContacts, ({ time, at, clip, gain, pitch }) => {
        if (
          typeof time !== "number" ||
          !Number.isFinite(time) ||
          Math.abs(Date.now() / 1000 - time) > 0.45 ||
          !Array.isArray(at) ||
          at.length !== 3 ||
          !at.every(Number.isFinite) ||
          !isBump(clip) ||
          typeof gain !== "number" ||
          !(gain > 0 && gain <= 1) ||
          typeof pitch !== "number" ||
          !(pitch >= 0.7 && pitch <= 1.3)
        )
          return;
        const [x, y, z] = at;
        const p = camera.position;
        if ((x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2 < 35 ** 2)
          audioManager.playBump([x, y, z], clip, gain, pitch);
      }),
    [sync, camera],
  );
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
