import { frameBlend, MotionHistory, networkTime } from "@/sync/motion";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useRapier } from "@react-three/rapier";
import type { RapierRigidBody } from "@react-three/rapier";
import { useGameSync } from "@/sync/GameSyncProvider";
import { audioManager } from "@/audio/AudioManager";
import { getPlayerColor, getPlayerEmoji } from "@/utils/colors";
import { getEmojiTexture } from "@/utils/emojiTexture";
import {
  GROUND_RAY_COLLISION_GROUPS,
  REMOTE_PLAYER_COLLISION_GROUPS,
} from "@/constants/physics";
const _targetEuler = new THREE.Euler(0, 0, 0, "XYZ");
const _targetQuat = new THREE.Quaternion();
const _leanAxis = new THREE.Vector3();
const _leanQuat = new THREE.Quaternion();
const _toTarget = new THREE.Vector3();
const _right = new THREE.Vector3();

const MAX_PILL_LEAN = 0.05;

// Every avatar uses the same pill / face quad / label quad — only the materials
// differ per player, so the geometry is allocated once for the whole session.
const pillGeometry = new THREE.CapsuleGeometry(0.3, 1.4, 4, 8);
const faceGeometry = new THREE.PlaneGeometry(0.6, 0.6);
const labelGeometry = new THREE.PlaneGeometry(1.0, 0.25);

// Synced position is camera/eye level (rigidBody.y + 0.83 from PlayerController).
// Offset the mesh back down so the pill sits on the ground.
const CAMERA_HEIGHT_OFFSET = 0.83;

// Height above the mesh center to place the name label (just above capsule top).
const LABEL_Y_OFFSET = 1.15;

function releaseAvatar(mesh: THREE.Mesh) {
  mesh.traverse((child) => {
    if (child instanceof THREE.Mesh) child.material.dispose();
  });
}
function createNameTexture(
  name: string,
  colorHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 56, 28);
  ctx.fill();

  ctx.fillStyle = colorHex;
  ctx.font = "bold 30px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, 128, 34, 240);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function RemotePlayers() {
  const { getPlayers } = useGameSync();
  const { camera } = useThree();
  const { rapier, world } = useRapier();
  const groupRef = useRef<THREE.Group>(null);

  // Use maps to track existing player meshes and rigid bodies
  const playerMeshes = useRef(new Map<number, THREE.Mesh>());
  const playerBodies = useRef(new Map<number, RapierRigidBody>());
  const labelMeshes = useRef(new Map<number, THREE.Mesh>());
  const rayRef = useRef<InstanceType<typeof rapier.Ray> | null>(null);

  useEffect(() => {
    const bodies = playerBodies.current;
    const meshes = playerMeshes.current;
    const labels = labelMeshes.current;
    const group = groupRef.current;
    return () => {
      bodies.forEach((body) => {
        if (world.getRigidBody(body.handle)) {
          world.removeRigidBody(body);
        }
      });
      bodies.clear();
      meshes.forEach((mesh) => {
        group?.remove(mesh);
        releaseAvatar(mesh);
      });
      meshes.clear();
      labels.forEach((label) => {
        group?.remove(label);
        (label.material as THREE.MeshBasicMaterial).map?.dispose();
        releaseAvatar(label);
      });
      labels.clear();
    };
  }, [world]);

  // We manually manage the children of the group based on getPlayers()
  // to avoid causing React re-renders 20 times a second.
  useFrame((_, dt) => {
    const blend = frameBlend(dt);
    const now = networkTime();
    if (!groupRef.current) return;
    const players = getPlayers();

    // Create new meshes & update existing
    players.forEach((state, id) => {
      let mesh = playerMeshes.current.get(id);

      if (!mesh) {
        // Create simple avatar representation (a capsule)
        const colorIdx = state.colorIndex ?? 0;
        const color = new THREE.Color(getPlayerColor(colorIdx));

        const material = new THREE.MeshLambertMaterial({ color });
        mesh = new THREE.Mesh(pillGeometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.colorIndex = colorIdx;

        const emoji = getPlayerEmoji(state.emojiIndex ?? 0);
        const emojiTexture = getEmojiTexture(emoji);
        const faceMaterial = new THREE.MeshBasicMaterial({
          map: emojiTexture,
          transparent: true,
          depthWrite: false,
        });
        const faceMesh = new THREE.Mesh(faceGeometry, faceMaterial);
        faceMesh.position.set(0, CAMERA_HEIGHT_OFFSET, -0.31);
        faceMesh.rotation.y = Math.PI;
        mesh.add(faceMesh);

        playerMeshes.current.set(id, mesh);
        groupRef.current!.add(mesh);

        // Create name label
        const name = state.name ?? "Player";
        const colorHex = getPlayerColor(state.colorIndex ?? 0);
        const labelTexture = createNameTexture(name, colorHex);
        const labelMat = new THREE.MeshBasicMaterial({
          map: labelTexture,
          transparent: true,
          depthWrite: false,
        });
        const label = new THREE.Mesh(labelGeometry, labelMat);
        label.userData.labelName = name;
        label.userData.colorHex = colorHex;
        labelMeshes.current.set(id, label);
        groupRef.current!.add(label);

        // Create kinematic rigid body + capsule collider for physics collisions
        if (state.position) {
          const [tx, ty, tz] = state.position;
          mesh.position.set(tx, ty - CAMERA_HEIGHT_OFFSET, tz);
          const adjustedY = ty - CAMERA_HEIGHT_OFFSET;
          const bodyDesc =
            rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
              tx,
              adjustedY,
              tz,
            );
          const body = world.createRigidBody(bodyDesc);
          const colliderDesc = rapier.ColliderDesc.capsule(
            0.7,
            0.3,
          ).setCollisionGroups(REMOTE_PLAYER_COLLISION_GROUPS);
          world.createCollider(colliderDesc, body);
          playerBodies.current.set(id, body);
        }
      } else {
        // Update color if the player's assigned color changed (e.g. after initial assignment)
        const colorIdx = state.colorIndex ?? 0;
        if (mesh.userData.colorIndex !== colorIdx) {
          mesh.userData.colorIndex = colorIdx;
          (mesh.material as THREE.MeshLambertMaterial).color.set(
            getPlayerColor(colorIdx),
          );
        }

        // Update label texture if name changed
        const label = labelMeshes.current.get(id);
        if (label) {
          const name = state.name ?? "Player";
          const colorHex = getPlayerColor(state.colorIndex ?? 0);
          if (
            label.userData.labelName !== name ||
            label.userData.colorHex !== colorHex
          ) {
            const oldMat = label.material as THREE.MeshBasicMaterial;
            oldMat.map?.dispose();
            oldMat.map = createNameTexture(name, colorHex);
            oldMat.needsUpdate = true;
            label.userData.labelName = name;
            label.userData.colorHex = colorHex;
          }
        }
      }

      // Billboard label above player's head
      const label = labelMeshes.current.get(id);
      if (label && mesh.position) {
        label.position.set(
          mesh.position.x,
          mesh.position.y + LABEL_Y_OFFSET,
          mesh.position.z,
        );
        label.quaternion.copy(camera.quaternion);
      }

      const history: MotionHistory = (mesh.userData.motion ??=
        new MotionHistory());
      if (
        state.position &&
        state.rotation &&
        state.sampleMs &&
        mesh.userData.last !== state.sampleMs
      ) {
        history.push(state.sampleMs, now, state.position, state.rotation);
        mesh.userData.last = state.sampleMs;
      }
      const buffered = history.sample(now);
      // Smoothly interpolate position and rotation
      if (state.position) {
        const [tx, ty, tz] = buffered ? history.position : state.position;
        const adjustedY = ty - CAMERA_HEIGHT_OFFSET;
        _toTarget.set(tx, adjustedY, tz).sub(mesh.position);
        const yaw = state.rotation ? state.rotation[1] : 0;
        _right.set(1, 0, 0).applyEuler(_targetEuler.set(0, yaw, 0));
        const lateral = _toTarget.dot(_right);
        const targetLean = Math.max(
          -MAX_PILL_LEAN,
          Math.min(MAX_PILL_LEAN, lateral * 0.4),
        );
        const currentLean = (mesh.userData.leanAngle ?? 0) as number;
        mesh.userData.leanAngle =
          currentLean + (targetLean - currentLean) * frameBlend(dt, 0.12);

        mesh.position.addScaledVector(
          _toTarget,
          _toTarget.lengthSq() > 25 ? 1 : blend,
        );

        // Drive kinematic body alongside mesh position
        let body = playerBodies.current.get(id);
        if (!body) {
          const bodyDesc =
            rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
              state.position[0],
              state.position[1] - CAMERA_HEIGHT_OFFSET,
              state.position[2],
            );
          body = world.createRigidBody(bodyDesc);
          const colliderDesc = rapier.ColliderDesc.capsule(
            0.7,
            0.3,
          ).setCollisionGroups(REMOTE_PLAYER_COLLISION_GROUPS);
          world.createCollider(colliderDesc, body);
          playerBodies.current.set(id, body);
        } else {
          body.setNextKinematicTranslation({
            x: state.position[0],
            y: state.position[1] - CAMERA_HEIGHT_OFFSET,
            z: state.position[2],
          });
        }

        // Update audio positioning
        audioManager.updateRemotePlayer(id, [
          mesh.position.x,
          mesh.position.y,
          mesh.position.z,
        ]);

        // Throttled Audio Occlusion via Raycasting (5Hz to save CPU)
        const now = performance.now();
        if (
          !mesh.userData.lastRaycast ||
          now - mesh.userData.lastRaycast > 200
        ) {
          mesh.userData.lastRaycast = now;
          // Use the same spatial query as targeting. Ignore scenery without
          // collision, avatars, signs and the local weapon.
          const dir = _toTarget.subVectors(mesh.position, camera.position);
          const dist = dir.length();
          const ray = (rayRef.current ??= new rapier.Ray(camera.position, dir));
          ray.origin = camera.position;
          ray.dir = dir.normalize();
          const blocked =
            dist > 0.5 &&
            world.castRay(
              ray,
              dist - 0.5,
              true,
              undefined,
              GROUND_RAY_COLLISION_GROUPS,
            ) !== null;
          audioManager.setOcclusion(id, blocked);
        }
      }
      if (state.rotation) {
        _targetEuler.set(
          state.rotation[0],
          state.rotation[1],
          state.rotation[2],
          "XYZ",
        );
        if (buffered) _targetQuat.copy(history.rotation);
        else _targetQuat.setFromEuler(_targetEuler);

        // Apply lean: tilt pill around the player's horizontal forward axis
        const leanAngle = (mesh.userData.leanAngle ?? 0) as number;
        if (Math.abs(leanAngle) > 0.0005) {
          const yaw = state.rotation[1];
          _leanAxis.set(0, 0, -1).applyEuler(_targetEuler.set(0, yaw, 0));
          _leanQuat.setFromAxisAngle(_leanAxis, leanAngle);
          _targetQuat.premultiply(_leanQuat);
        }

        mesh.quaternion.slerp(_targetQuat, blend);
      }
    });

    // Remove stale meshes and rigid bodies
    playerMeshes.current.forEach((mesh, id) => {
      if (!players.has(id)) {
        groupRef.current!.remove(mesh);
        releaseAvatar(mesh);
        playerMeshes.current.delete(id);

        const body = playerBodies.current.get(id);
        if (body) {
          if (world.getRigidBody(body.handle)) {
            world.removeRigidBody(body);
          }
          playerBodies.current.delete(id);
        }

        const label = labelMeshes.current.get(id);
        if (label) {
          groupRef.current!.remove(label);
          (label.material as THREE.MeshBasicMaterial).map?.dispose();
          releaseAvatar(label);
          labelMeshes.current.delete(id);
        }
      }
    });
  });

  return <group ref={groupRef} />;
}
