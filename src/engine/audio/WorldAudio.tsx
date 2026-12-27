import { networkTime } from "@/engine/networking/motion";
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
import { HANDLING_CUE, isHandlingSound } from "./handling";
import type { Position } from "./RoomAcoustics";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { useGameSync } from "@/engine/networking/GameSyncProvider";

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
            time: networkTime() / 1000,
            at,
            clip,
            gain,
            pitch,
          });
        else audioManager.playBump(at, clip, gain, pitch);
      },
    );
  });
  useEffect(() => {
    if (!sync) return;
    function audible(at: unknown, time: unknown): at is Position {
      if (
        typeof time !== "number" ||
        !Number.isFinite(time) ||
        Math.abs(networkTime() / 1000 - time) > 0.45 ||
        !Array.isArray(at) ||
        at.length !== 3 ||
        !at.every(Number.isFinite)
      )
        return false;
      const [x, y, z] = at;
      const p = camera.position;
      return (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2 < 35 ** 2;
    }
    const stopContacts = sync.world.listen(
      gunContacts,
      ({ time, at, clip, gain, pitch }) => {
        if (
          audible(at, time) &&
          isBump(clip) &&
          typeof gain === "number" &&
          gain > 0 &&
          gain <= 1 &&
          typeof pitch === "number" &&
          pitch >= 0.7 &&
          pitch <= 1.3
        )
          audioManager.playBump(at, clip, gain, pitch);
      },
    );
    const stopHandling = sync.world.listen(
      HANDLING_CUE,
      ({ time, at, action, strength }) => {
        if (
          audible(at, time) &&
          isHandlingSound(action) &&
          typeof strength === "number" &&
          strength >= 0 &&
          strength <= 1
        )
          audioManager.playHandling(at, action, strength);
      },
    );
    return () => {
      stopContacts();
      stopHandling();
    };
  }, [sync, camera]);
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
    const contact = new Vector3();
    return audioManager.bindWorld({
      zoneAt([x, , z]) {
        if (inRange({ x, z })) return "range";
        if (inLab({ x, z })) return "lab";
        return z >= COURT.entryZ ? "court" : "atrium";
      },
      blocked([x, y, z], [sx, sy, sz], effect) {
        const distance = Math.hypot(sx - x, sy - y, sz - z);
        ray.origin.x = x;
        ray.origin.y = y;
        ray.origin.z = z;
        ray.dir.x = (sx - x) / distance;
        ray.dir.y = (sy - y) / distance;
        ray.dir.z = (sz - z) / distance;
        // Stop just short of the emitting surface (e.g. a wall impact).
        const hit = world.castRay(
          ray,
          distance - 0.04,
          false,
          undefined,
          GROUND_RAY_COLLISION_GROUPS,
        );
        if (!hit) return false;
        if (effect !== "collision" && effect !== "break") return true;
        // A contact on the underside of a prop is audible from above.
        // Only exempt a moving body touching the sound's actual origin.
        const body = hit.collider.parent();
        if (!body?.isDynamic()) return true;
        contact.set(sx, sy, sz);
        for (let i = 0; i < body.numColliders(); i++) {
          const near = body.collider(i).projectPoint(contact, true);
          if (near && contact.distanceToSquared(near.point) < 0.04 ** 2)
            return false;
        }
        return true;
      },
    });
  }, [world, rapier]);
  return null;
}
