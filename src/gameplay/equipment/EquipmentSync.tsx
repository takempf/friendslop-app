import {
  EQUIPMENT_RECEIVE_PRIORITY,
  EQUIPMENT_SEND_PRIORITY,
  PHYSICS_STEP,
} from "@/engine/physics/frameOrder";
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  useBeforePhysicsStep,
  useAfterPhysicsStep,
  useRapier,
} from "@react-three/rapier";
import { Quaternion } from "three";
import { useEquipment } from "./EquipmentContext";
import { EQUIPMENT } from "./equipment";
import { fitsRack, freeSlot, placeOnRack } from "./racks";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import {
  BALL_COLLISION_GROUPS,
  HELD_BALL_COLLISION_GROUPS,
} from "@/constants/physics";
import {
  recoverSnapshot,
  compareSnapshots,
  type OwnedSnapshot,
} from "./replication";
import type { EntitySnapshot } from "@/engine/networking/IGameSync";

const REMOTE_BLEND = 1 - Math.exp(-18 * PHYSICS_STEP);
const rotation = new Quaternion();
const targetRotation = new Quaternion();

export function EquipmentSync() {
  const { rapier } = useRapier();
  const {
    bodyRefs,
    heldEntityRef,
    completedEye,
    heldPose,
    ownedEntityIds,
    ownerVersions,
    ownerIds,
    entityGameData,
    rackSlots,
    releaseFromRack,
  } = useEquipment();
  const { sync, myId, getPlayers, remoteEntityStates } = useGameSync();
  const sequence = useRef(0);
  const tick = useRef(0);
  const published = useRef(0);
  const lastPose = useRef<number[]>([]);
  const lastSend = useRef(-60);
  const previousMotion = useRef(new Map<number, OwnedSnapshot>());
  const hadMotion = useRef(false);
  const checkpoints = useRef(
    new Map<
      number,
      {
        version: number;
        held: boolean;
        sleeping: boolean;
        time: number;
        rackSlot: number;
        data: EntitySnapshot["gameData"];
      }
    >(),
  );
  const orphanSince = useRef(new Map<number, number>());

  // Resolve ownership before publishing. Only accepted targets may drive
  // kinematic bodies, once per actual step even during catch-up.
  const handoffs = useRef(new Set<number>());
  const targets = useRef(new Map<number, OwnedSnapshot>());
  useBeforePhysicsStep(() => {
    targets.current.forEach((remote, id) => {
      // A pickup earlier in this step supersedes the remote follow target.
      const body = bodyRefs.current[id];
      if (!body || ownedEntityIds.current.has(id)) return;
      const p = body.translation();
      const distance = Math.hypot(
        p.x - remote.pos[0],
        p.y - remote.pos[1],
        p.z - remote.pos[2],
      );
      const blend =
        handoffs.current.delete(id) || distance > 5 ? 1 : REMOTE_BLEND;
      body.setNextKinematicTranslation({
        x: p.x + (remote.pos[0] - p.x) * blend,
        y: p.y + (remote.pos[1] - p.y) * blend,
        z: p.z + (remote.pos[2] - p.z) * blend,
      });
      const q = body.rotation();
      rotation.set(q.x, q.y, q.z, q.w);
      targetRotation.fromArray(remote.rot);
      body.setNextKinematicRotation(rotation.slerp(targetRotation, blend));
    });
  });

  useFrame(() => {
    targets.current.clear();
    if (!sync) return;
    const now = performance.now();
    const peers = getPlayers();
    const elected = Math.min(myId, ...peers.keys());
    remoteEntityStates.current.forEach((remote, id) => {
      const body = bodyRefs.current[id];
      if (!body) return;
      const local: OwnedSnapshot = {
        ...remote,
        ownerId: ownerIds.current.get(id) ?? -1,
        ownerVersion: ownerVersions.current.get(id) ?? 0,
        sequence: 0,
      };
      if (
        ownedEntityIds.current.has(id) &&
        compareSnapshots(remote, local) <= 0
      )
        return;
      // Compare ownership separately from motion sequence for local authorities.
      if (
        ownedEntityIds.current.has(id) &&
        remote.ownerVersion === local.ownerVersion &&
        remote.ownerId === myId
      )
        return;
      if (compareSnapshots(remote, local) < 0) return;
      if (heldEntityRef.current === id) heldEntityRef.current = -1;
      const changedOwner =
        ownerIds.current.get(id) !== remote.ownerId ||
        ownerVersions.current.get(id) !== remote.ownerVersion;
      if (changedOwner) {
        orphanSince.current.delete(id);
        if (ownerIds.current.has(id)) handoffs.current.add(id);
      }
      ownedEntityIds.current.delete(id);
      previousMotion.current.delete(id);
      ownerVersions.current.set(id, remote.ownerVersion ?? 0);
      ownerIds.current.set(id, remote.ownerId);
      entityGameData.current.set(id, remote.gameData);
      const slot = remote.rackSlot;
      const racked = !remote.held && slot !== undefined && fitsRack(id, slot);
      if (racked) {
        if (changedOwner || rackSlots.current[id] !== slot)
          placeOnRack(rapier, body, rackSlots.current, id, slot);
        handoffs.current.delete(id);
      } else {
        // A newly issued game item starts in the remote hand or in flight.
        // Never interpolate the first frame up from hidden storage.
        if (EQUIPMENT[id]?.automatic && rackSlots.current[id] >= 0) {
          const [x, y, z] = remote.pos;
          body.setTranslation({ x, y, z }, true);
          body.setRotation(targetRotation.fromArray(remote.rot), true);
        }
        releaseFromRack(id);
      }

      // Give awareness time to discover a late-joining checkpoint's owner.
      if (!peers.has(remote.ownerId) && elected === myId) {
        const since = orphanSince.current.get(id) ?? now;
        orphanSince.current.set(id, since);
        if (now - since > 3000) {
          const recovered = recoverSnapshot(remote, myId);
          entityGameData.current.set(id, recovered.gameData);
          ownerVersions.current.set(id, recovered.ownerVersion!);
          ownerIds.current.set(id, myId);
          ownedEntityIds.current.add(id);
          remoteEntityStates.current.delete(id);
          orphanSince.current.delete(id);
          if (racked) return;
          body.setBodyType(rapier.RigidBodyType.Dynamic, true);
          body.setTranslation(
            { x: remote.pos[0], y: remote.pos[1], z: remote.pos[2] },
            true,
          );
          body.setRotation(targetRotation.fromArray(remote.rot), true);
          body.collider(0)?.setCollisionGroups(BALL_COLLISION_GROUPS);
          body.setLinvel(
            { x: recovered.vel[0], y: recovered.vel[1], z: recovered.vel[2] },
            true,
          );
          body.setAngvel(
            {
              x: recovered.angvel[0],
              y: recovered.angvel[1],
              z: recovered.angvel[2],
            },
            true,
          );
          return;
        }
      } else orphanSince.current.delete(id);
      if (racked) return;
      body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
      body
        .collider(0)
        ?.setCollisionGroups(
          remote.held ? HELD_BALL_COLLISION_GROUPS : BALL_COLLISION_GROUPS,
        );
      targets.current.set(id, remote);
    });
    // Two players can choose the same empty seat before receiving each
    // other's checkpoint. Only the higher ID's owner moves their own item.
    const slots = rackSlots.current;
    for (const id of ownedEntityIds.current) {
      const body = bodyRefs.current[id];
      if (!body || slots[id] < 0 || slots.indexOf(slots[id]) === id) continue;
      const alternative = freeSlot(id, slots);
      if (alternative !== undefined)
        placeOnRack(rapier, body, slots, id, alternative);
    }
  }, EQUIPMENT_RECEIVE_PRIORITY);

  // Reliable transitions must survive even if several steps share a render.
  function capture(states?: Record<number, EntitySnapshot>) {
    if (!sync) return;
    const now = tick.current;
    ownedEntityIds.current.forEach((id) => {
      const body = bodyRefs.current[id];
      if (!body) return;
      const old = checkpoints.current.get(id);
      const held = heldEntityRef.current === id;
      const data = entityGameData.current.get(id);
      const changed =
        !old ||
        old.version !== ownerVersions.current.get(id) ||
        old.held !== held ||
        old.rackSlot !== rackSlots.current[id] ||
        old.data?.revision !== data?.revision ||
        // Late joiners and orphan recovery need the current stroke and
        // seated ammunition even if the owner never moves again.
        old.data?.swingAt !== data?.swingAt ||
        old.data?.seated !== data?.seated ||
        old.data?.spent !== data?.spent ||
        (typeof data?.ammo === "number" &&
          typeof old.data?.ammo === "number" &&
          data.ammo > old.data.ammo) ||
        old.data?.boltAt !== data?.boltAt ||
        old.data?.reloadAt !== data?.reloadAt ||
        (!held && old.data !== data && data?.revision === undefined);
      if (!states && !changed) return;
      const authoredPose =
        heldEntityRef.current === id ? heldPose.current.get(id) : null;
      const p = authoredPose?.position ?? body.translation(),
        r = authoredPose?.rotation ?? body.rotation(),
        v = body.linvel(),
        a = body.angvel();
      // Rotated kinematic bodies can report a tiny velocity on the tick
      // they return. A seated item's pose is defined exactly by its slot.
      const slot = rackSlots.current[id];
      const seat = !held && slot >= 0 ? EQUIPMENT[slot] : undefined;
      const snapshot: OwnedSnapshot = {
        ownerId: myId,
        ownerVersion: ownerVersions.current.get(id) ?? 0,
        sequence: ++sequence.current,
        pos: seat ? [...seat.spawn] : [p.x, p.y, p.z],
        rot: seat ? seat.rackRotation.toArray() : [r.x, r.y, r.z, r.w],
        vel: seat ? [0, 0, 0] : [v.x, v.y, v.z],
        angvel: seat ? [0, 0, 0] : [a.x, a.y, a.z],
        held,
        ...(seat ? { rackSlot: slot } : {}),
        ...(data ? { gameData: data } : {}),
      };
      const sleeping =
        !held &&
        (body.isSleeping() || Math.hypot(v.x, v.y, v.z, a.x, a.y, a.z) < 0.05);
      if (states && (!sleeping || !old?.sleeping || changed)) {
        const prior = previousMotion.current.get(id);
        if (
          !prior ||
          !held ||
          !prior.held ||
          changed ||
          prior.gameData !== data ||
          snapshot.pos.some((v, i) => v !== prior.pos[i]) ||
          snapshot.rot.some((v, i) => v !== prior.rot[i])
        ) {
          states[id] = snapshot;
          previousMotion.current.set(id, snapshot);
        }
      }
      if (
        changed ||
        old.sleeping !== sleeping ||
        ((!sleeping || (data?.revision !== undefined && old.data !== data)) &&
          now - old.time >= 60)
      ) {
        sync.world.checkpoint(id, snapshot);
        checkpoints.current.set(id, {
          version: snapshot.ownerVersion ?? 0,
          held,
          sleeping,
          rackSlot: rackSlots.current[id],
          time: now,
          data,
        });
      }
    });
  }
  useAfterPhysicsStep(() => {
    tick.current++;
    capture();
  });
  useFrame(({ camera }) => {
    const slot = Math.floor(tick.current / 3);
    if (!sync || slot === published.current) return;
    published.current = slot;
    const states: Record<number, EntitySnapshot> = {};
    capture(states);
    const p = completedEye.current ?? camera.position,
      r = camera.rotation;
    const pose = [p.x, p.y, p.z, r.x, r.y, r.z];
    const moving = Object.keys(states).length > 0;
    if (
      !sync.pendingCues &&
      !moving &&
      !hadMotion.current &&
      tick.current - lastSend.current < 60 &&
      pose.every((n, i) => n === lastPose.current[i])
    )
      return;
    hadMotion.current = moving;
    lastPose.current = pose;
    lastSend.current = tick.current;
    sync.updateMyPresence({
      position: [p.x, p.y, p.z],
      rotation: [r.x, r.y, r.z],
      entityStates: states,
    });
  }, EQUIPMENT_SEND_PRIORITY);
  return null;
}
