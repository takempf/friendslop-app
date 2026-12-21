import { useRef } from "react";
import * as THREE from "three";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { shotCredit } from "./scoring";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import type { EquipmentBehavior } from "@/gameplay/equipment/EquipmentBehavior";
import { audioManager } from "@/engine/audio/AudioManager";
import { BALL_RADIUS, BALL_GATHER_ROTATION } from "@/constants/basketball";
import { gameConfig } from "@/config";
import { TARGET_KINDS } from "@/engine/targeting/types";
const GATHER_DURATION = 0.1;
const _viewForward = new THREE.Vector3(),
  _right = new THREE.Vector3(),
  _holdPos = new THREE.Vector3();
const _LOCAL_X_AXIS = new THREE.Vector3(1, 0, 0);
const _gatherQuat = new THREE.Quaternion(),
  _heldBallRot = new THREE.Quaternion();
export function useBasketballBehavior(
  challengeRelease: (
    id: number,
    shotId: string,
    ground: [number, number],
  ) => number | undefined,
): EquipmentBehavior {
  const { broadcastSoundEvent, sync, myId } = useGameSync();
  const { entityGameData, ownerVersions } = useEquipment();
  const dribbleTime = useRef(0),
    dribbleBlend = useRef(0),
    dribbleSide = useRef(1),
    holdLift = useRef(0),
    prevDribbleSin = useRef(0);
  return {
    throwSettings: () => gameConfig,
    aimTargetKind: TARGET_KINDS.hoop,
    onThrow({ id, groundPosition }) {
      if (!sync) return;
      const shot = shotCredit(
        id,
        myId,
        ownerVersions.current.get(id) ?? 0,
        sync.world.epoch("scores"),
        groundPosition,
        sync.myColorIndex,
      );
      const challengeEnd = challengeRelease(id, shot.shotId, groundPosition);
      entityGameData.current.set(
        id,
        challengeEnd === undefined ? shot : { ...shot, challengeEnd },
      );
    },
    hold(
      {
        camera,
        direction,
        delta,
        secondsAhead = 0,
        moving,
        moveX,
        charging: isCharging,
        chargeSeconds,
        bodyY,
        relativeRotation,
      },
      position,
      rotation,
    ) {
      // Preview the fractional tick from the last committed state. Sampling
      // extra frames must never advance the bounce clock or emit a sound.
      const elapsed = delta || secondsAhead;
      const dribbling = moving && !isCharging;
      const blend = THREE.MathUtils.lerp(
        dribbleBlend.current,
        dribbling ? 1 : 0,
        Math.min(elapsed * 8, 1),
      );

      _viewForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      _heldBallRot
        .setFromUnitVectors(_viewForward, direction)
        .multiply(camera.quaternion);
      _right.set(1, 0, 0).applyQuaternion(_heldBallRot);

      // Hold position: slightly in front of camera
      _holdPos
        .copy(camera.position)
        .addScaledVector(direction, BALL_RADIUS * 2 + 0.55);
      const holdX = _holdPos.x;
      const lift = THREE.MathUtils.lerp(
        holdLift.current,
        isCharging ? 1 : 0,
        Math.min(elapsed * 8, 1),
      );
      const holdY = _holdPos.y - 0.15 - (1 - lift) * 0.2;
      const holdZ = _holdPos.z;

      // Determine dribble side: continuous from analog strafing
      let targetSide = dribbleSide.current;
      if (moveX > 0.1) targetSide = 1;
      else if (moveX < -0.1) targetSide = -1;
      const side = THREE.MathUtils.lerp(
        dribbleSide.current,
        targetSide,
        Math.min(elapsed * 5, 1),
      );

      // Dribble position: to the side (based on dribbleSide), bouncing on the floor
      const phase =
        dribbleTime.current + (dribbling ? elapsed * Math.PI * 2.2 : 0);
      const sinT = Math.sin(phase);
      const bounceT = Math.pow(Math.abs(sinT), 0.4);
      const floorY = bodyY - 1 + BALL_RADIUS;
      const hipY = holdY;
      const dribbleX =
        camera.position.x + _right.x * 0.5 * side + direction.x * 0.6;
      const dribbleY = floorY + (hipY - floorY) * bounceT;
      const dribbleZ =
        camera.position.z + _right.z * 0.5 * side + direction.z * 0.6;

      // Floor-contact sound: detect when sin(dribbleTime) changes sign
      if (delta > 0 && prevDribbleSin.current * sinT < 0 && blend > 0.25) {
        const impactSpeed = 3.2 + blend * 1.2;
        const bouncePos: [number, number, number] = [
          dribbleX,
          floorY,
          dribbleZ,
        ];
        audioManager.playBounceSound(bouncePos, "floor", impactSpeed);
        broadcastSoundEvent({
          id: (Date.now() * 1000 + Math.random() * 1000) | 0,
          pos: bouncePos,
          surface: "floor",
          speed: impactSpeed,
        });
      }
      if (delta > 0) {
        dribbleBlend.current = blend;
        holdLift.current = lift;
        dribbleSide.current = side;
        dribbleTime.current = phase;
        prevDribbleSin.current = sinT;
      }

      const finalX = holdX + (dribbleX - holdX) * blend;
      const finalY = holdY + (dribbleY - holdY) * blend;
      const finalZ = holdZ + (dribbleZ - holdZ) * blend;
      position.set(finalX, finalY, finalZ);

      // Gather rotation: rotate backward around camera's horizontal axis
      const gatherProgress = isCharging
        ? Math.min((chargeSeconds + secondsAhead) / GATHER_DURATION, 1)
        : 0;
      const gatherAngle = gatherProgress * BALL_GATHER_ROTATION;
      _gatherQuat.setFromAxisAngle(_LOCAL_X_AXIS, gatherAngle);
      rotation
        .copy(_heldBallRot)
        .multiply(_gatherQuat)
        .multiply(relativeRotation);
    },
  };
}
