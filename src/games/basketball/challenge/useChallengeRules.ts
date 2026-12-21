import { useContext, useEffect } from "react";
import { useRapier, type RapierRigidBody } from "@react-three/rapier";
import type { Vector3Like } from "three";
import { BALL_RADIUS, CHALLENGE_BALL_IDS } from "@/constants/basketball";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { placeOnRack } from "@/gameplay/equipment/racks";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { ChallengeContext } from "./challenge";
import { BASKET_CUE } from "@/games/basketball/scoring";

// Rapier's contact friction stops sliding but an ideal sphere can roll for
// most of the round. Apply rolling resistance only on the hardwood, after
// the bounces die out. Let Rapier decide when the ball is actually asleep.
const rollDecay = Math.exp(-1.5 * PHYSICS_STEP);
function slowRoll(body: RapierRigidBody) {
  if (body.translation().y > BALL_RADIUS + 0.003) return;
  const v = body.linvel();
  if (Math.abs(v.y) > 0.1) return;
  const spin = body.angvel();
  body.setLinvel({ x: v.x * rollDecay, y: v.y, z: v.z * rollDecay }, false);
  body.setAngvel(
    { x: spin.x * rollDecay, y: spin.y * rollDecay, z: spin.z * rollDecay },
    false,
  );
}

export function useChallengeRules(active: boolean) {
  const game = useContext(ChallengeContext);
  const { rapier } = useRapier();
  const { sync, myId } = useGameSync();
  const {
    heldEntityRef,
    heldPropRef,
    heldPose,
    rackSlots,
    bodyRefs,
    ownedEntityIds,
    entityGameData,
    lastThrowRef,
  } = useEquipment();
  const world = sync?.world;

  useEffect(() => {
    if (!game || !world) return;
    return world.listen(BASKET_CUE, ({ id, shooter, end, challenge }) => {
      if (
        challenge === true &&
        shooter === myId &&
        typeof id === "string" &&
        typeof end === "number"
      )
        game.made(id, end);
    });
  }, [world, game, myId]);

  function returnBalls(feeding: boolean) {
    // The owner also cleans up loose balls recovered from a departed peer.
    for (const id of ownedEntityIds.current) {
      if (rackSlots.current[id] >= 0 || !CHALLENGE_BALL_IDS.includes(id))
        continue;
      const body = bodyRefs.current[id];
      if (!body) continue;
      const held = heldEntityRef.current === id;
      if (held) {
        if (feeding) continue;
      } else {
        // The scoring window can close while the rebound is still moving.
        const shot = entityGameData.current.get(id)?.shotId;
        if (typeof shot === "string" && !game?.inFlight(shot))
          entityGameData.current.delete(id);
        if (!body.isSleeping()) {
          slowRoll(body);
          continue;
        }
      }
      if (held) {
        heldPose.current.release(id, body);
        heldEntityRef.current = -1;
      }
      if (lastThrowRef.current.idx === id) lastThrowRef.current.idx = -1;
      entityGameData.current.delete(id);
      placeOnRack(rapier, body, rackSlots.current, id, id);
    }
  }

  function availableBall(end: number) {
    // Start at opposite ends of the reserve for simultaneous rounds.
    const count = CHALLENGE_BALL_IDS.length;
    for (let offset = 0; offset < count; offset++) {
      const index = (myId + offset) % count;
      const id = CHALLENGE_BALL_IDS[end < 0 ? index : count - 1 - index];
      if (rackSlots.current[id] === id && bodyRefs.current[id]) return id;
    }
  }

  return {
    beforeInput(now: number, player: Vector3Like) {
      if (!game) return;
      const held = heldEntityRef.current;
      if (
        game.active &&
        (heldPropRef.current ||
          (held >= 0 && !CHALLENGE_BALL_IDS.includes(held)))
      )
        game.cancel();
      game.advance(now, player);
      returnBalls(game.phase === "shooting");
      if (!active || !game.canRefill) return;
      const id = held < 0 ? availableBall(game.end) : undefined;
      game.setWaiting(held < 0 && id === undefined);
      return id;
    },
    release(id: number, shotId: string, ground: [number, number]) {
      if (!CHALLENGE_BALL_IDS.includes(id)) return;
      return game?.release(shotId, ground) ? game.end : 0;
    },
  };
}
