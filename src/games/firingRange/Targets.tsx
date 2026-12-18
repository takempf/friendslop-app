import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useLayoutEffect, useRef, useState } from "react";
import { Color, InstancedMesh, Object3D } from "three";
import { audioManager } from "@/audio/AudioManager";
import { RANGE, TARGETS } from "@/constants/range";
import { usePhysicsAnimation } from "@/gameplay/usePhysicsAnimation";
import { CHIP_LIMIT, Debris } from "@/level/debris";
import { useRangeSession } from "./FiringRangeProvider";
import { clamp, suspension, targetFace, targetShard, trolley } from "./models";
import { HITS_TO_BREAK, type RangeTarget } from "./trials";

function geometry() {
  return {
    plate: targetFace(),
    shard: targetShard(),
    clamp: clamp(),
    trolley: trolley().rotateY(Math.PI / 2),
    rod: suspension().rotateY(-Math.PI / 2),
  };
}

export function Targets() {
  const [parts] = useState(geometry);
  const [debris] = useState(() => new Debris("disc"));
  const { rapier, world } = useRapier();
  const range = useRangeSession();
  const chips = useRef<InstancedMesh>(null);
  const carrier = useRef<InstancedMesh>(null);
  const rod = useRef<InstancedMesh>(null);
  const head = useRef<InstancedMesh>(null);
  const face = useRef<InstancedMesh>(null);
  const meter = useRef<InstancedMesh>(null);
  const previous = useRef<RangeTarget[]>([]);
  const transform = useRef<Object3D>(null);
  const tint = useRef<Color>(null);

  useFrame(() => {
    const targets = previous.current;
    const now = Date.now() / 1000;
    let changed = false;
    for (const index of TARGETS.keys()) {
      const target = range.target(index, now);
      const last = targets[index];
      if (last?.visible && target.damage >= HITS_TO_BREAK) {
        const plate = {
          id: TARGETS[index].plateId,
          face: target.point.toArray(),
        };
        debris.burst(rapier, world, plate, target.angle);
        audioManager.playCeramicSound(plate.face);
      }
      if (
        !last ||
        last.visible !== target.visible ||
        last.damage !== target.damage ||
        last.angle !== target.angle ||
        !last.point.equals(target.point)
      ) {
        targets[index] = target;
        changed = true;
      }
    }

    // Practice targets stand still most of the time. Leave their instance
    // buffers and bounding spheres alone until something changes.
    if (!changed) return;
    const pose = (transform.current ??= new Object3D());
    const color = (tint.current ??= new Color());
    const carriers = carrier.current!,
      rods = rod.current!,
      heads = head.current!,
      faces = face.current!,
      meters = meter.current!;
    faces.count = 0;
    const top = RANGE.railHeight - 0.16;
    for (const target of targets) {
      const { index, point, angle, visible, damage } = target;
      const bottom = point.y + 0.91;
      pose.rotation.y = 0;
      pose.scale.set(1, 1, 1);
      pose.position.set(TARGETS[index].x, top + 0.064, point.z);
      pose.updateMatrix();
      carriers.setMatrixAt(index, pose.matrix);
      pose.position.set(point.x, (top + bottom) / 2, point.z);
      pose.scale.y = top - bottom;
      pose.updateMatrix();
      rods.setMatrixAt(index, pose.matrix);

      pose.position.copy(point);
      pose.scale.y = 1;
      pose.rotation.y = angle;
      pose.updateMatrix();
      heads.setMatrixAt(index, pose.matrix);
      if (visible) faces.setMatrixAt(faces.count++, pose.matrix);

      const remaining = visible ? 1 - damage / HITS_TO_BREAK : 1;
      pose.scale.x = remaining;
      pose.position
        .set(0.305 * (remaining - 1), 0.856, 0.094)
        .applyQuaternion(pose.quaternion)
        .add(point);
      pose.updateMatrix();
      meters.setMatrixAt(index, pose.matrix);
      meters.setColorAt(
        index,
        color.setHex(
          damage >= HITS_TO_BREAK ? 0xff4320 : !visible ? 0xffb134 : 0x72ffdf,
        ),
      );
    }
    meters.instanceColor!.needsUpdate = true;
    for (const batch of [carriers, rods, heads, faces, meters]) {
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
    }
  }, -0.55);
  useLayoutEffect(
    () => () => {
      debris.dispose(world);
      for (const shape of Object.values(parts)) shape.dispose();
    },
    [parts, debris, world],
  );
  usePhysicsAnimation(
    (dt) => debris.step(dt, world),
    (alpha) => {
      if (chips.current) debris.draw(chips.current, alpha);
    },
  );
  return (
    <>
      <instancedMesh
        ref={carrier}
        args={[parts.trolley, undefined, TARGETS.length]}
      >
        <meshStandardMaterial vertexColors roughness={0.34} metalness={0.45} />
      </instancedMesh>
      <instancedMesh ref={rod} args={[parts.rod, undefined, TARGETS.length]}>
        <meshStandardMaterial vertexColors roughness={0.39} metalness={0.4} />
      </instancedMesh>
      <instancedMesh
        name="range:clamps"
        ref={head}
        args={[parts.clamp, undefined, TARGETS.length]}
      >
        <meshStandardMaterial vertexColors roughness={0.32} metalness={0.36} />
      </instancedMesh>
      <instancedMesh
        name="range:meters"
        ref={meter}
        args={[undefined, undefined, TARGETS.length]}
      >
        <boxGeometry args={[0.61, 0.055, 0.012]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        name="range:targets"
        ref={face}
        args={[parts.plate, undefined, TARGETS.length]}
      >
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        name="range:chips"
        ref={chips}
        args={[parts.shard, undefined, CHIP_LIMIT]}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
    </>
  );
}
