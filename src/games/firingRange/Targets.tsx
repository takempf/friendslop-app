import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useLayoutEffect, useRef, useState } from "react";
import { Group, InstancedMesh, Mesh, MeshBasicMaterial } from "three";
import { audioManager } from "@/audio/AudioManager";
import { RANGE, TARGETS } from "@/constants/range";
import { usePhysicsAnimation } from "@/gameplay/usePhysicsAnimation";
import { CHIP_LIMIT, Debris } from "@/level/debris";
import { useRangeSession } from "./FiringRangeProvider";
import { clamp, suspension, targetFace, targetShard, trolley } from "./models";
import { HITS_TO_BREAK } from "./trials";

function geometry() {
  return {
    plate: targetFace(),
    shard: targetShard(),
    clamp: clamp(),
    trolley: trolley(),
    rod: suspension(),
  };
}

function Target({
  index,
  parts,
  debris,
}: {
  index: number;
  parts: ReturnType<typeof geometry>;
  debris: Debris;
}) {
  const range = useRangeSession();
  const { rapier, world } = useRapier();
  const carrier = useRef<Mesh>(null);
  const rod = useRef<Mesh>(null);
  const head = useRef<Group>(null);
  const face = useRef<Mesh>(null);
  const meter = useRef<Mesh>(null);
  const indicator = useRef<MeshBasicMaterial>(null);
  const intact = useRef(false);
  const slot = TARGETS[index];

  useFrame(() => {
    if (
      !carrier.current ||
      !rod.current ||
      !head.current ||
      !face.current ||
      !meter.current ||
      !indicator.current
    )
      return;
    const target = range.target(index, Date.now() / 1000);
    const { x, y, z } = target.point;
    const broken = target.damage >= HITS_TO_BREAK;
    if (intact.current && broken) {
      const plate = { id: slot.plateId, face: target.point.toArray() };
      debris.burst(rapier, world, plate, target.angle);
      audioManager.playCeramicSound(plate.face);
    }
    intact.current = target.visible;
    const top = RANGE.railHeight - 0.16;
    const bottom = y + 0.91;
    carrier.current.position.set(slot.x, top + 0.064, z);
    rod.current.position.set(x, (top + bottom) / 2, z);
    rod.current.scale.y = top - bottom;
    head.current.position.copy(target.point);
    head.current.rotation.y = target.angle;
    face.current.visible = target.visible;
    const remaining = target.visible
      ? (HITS_TO_BREAK - target.damage) / HITS_TO_BREAK
      : 1;
    meter.current.scale.x = remaining;
    meter.current.position.x = 0.305 * (remaining - 1);
    indicator.current.color.setHex(
      broken ? 0xff4320 : !target.visible ? 0xffb134 : 0x72ffdf,
    );
  }, -0.55);
  return (
    <>
      <mesh ref={carrier} rotation-y={Math.PI / 2} geometry={parts.trolley}>
        <meshStandardMaterial vertexColors roughness={0.34} metalness={0.45} />
      </mesh>
      <mesh ref={rod} rotation-y={-Math.PI / 2} geometry={parts.rod}>
        <meshStandardMaterial vertexColors roughness={0.39} metalness={0.4} />
      </mesh>
      <group ref={head}>
        <mesh geometry={parts.clamp}>
          <meshStandardMaterial
            vertexColors
            roughness={0.32}
            metalness={0.36}
          />
        </mesh>
        <mesh
          name={`range:meter:${index}`}
          ref={meter}
          position={[0, 0.856, 0.094]}
        >
          <boxGeometry args={[0.61, 0.055, 0.012]} />
          <meshBasicMaterial ref={indicator} toneMapped={false} />
        </mesh>
        <mesh name={`range:target:${index}`} ref={face} geometry={parts.plate}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      </group>
    </>
  );
}

export function Targets() {
  const [parts] = useState(geometry);
  const [debris] = useState(() => new Debris("disc"));
  const { world } = useRapier();
  const chips = useRef<InstancedMesh>(null);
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
      {TARGETS.map((slot, i) => (
        <Target key={slot.plateId} index={i} parts={parts} debris={debris} />
      ))}
      <instancedMesh
        ref={chips}
        args={[parts.shard, undefined, CHIP_LIMIT]}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
    </>
  );
}
