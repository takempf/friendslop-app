import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { InstancedMesh, Matrix4, Object3D, Vector3, type Texture } from "three";
import { displayCamera } from "@/engine/rendering/displayCamera";
import { audioManager } from "@/engine/audio/AudioManager";
import { inRange, RANGE, TARGET_RADIUS, TARGETS } from "@/constants/range";
import { useCeramic } from "@/gameplay/impacts/debris";
import { targetInk } from "@/world/summit/materials/markings";
import { useRangeSession } from "@/games/firingRange/FiringRangeProvider";
import { clamp, suspension, trolley } from "./models";
import { TARGET_HP, type RangeTarget } from "@/games/firingRange/trials/trials";
import { holeBatch, holePose } from "@/gameplay/impacts/bulletHoles";
import { prewarmImpact } from "@/gameplay/impacts/prewarmImpact";
import { useRangeCast } from "@/games/firingRange/useRangeRules";

// Project the same poses we draw, after the player's final camera update.
// Even stationary faces move on screen when the player turns or zooms.
function useTargetHealth(targets: RefObject<RangeTarget[]>) {
  const layer = useRef<HTMLElement | null>(null);
  const projection = useRef<Vector3>(null);
  const cast = useRangeCast();
  useLayoutEffect(() => {
    const hud = document.getElementById("range-health");
    layer.current = hud;
    return () => {
      if (hud) hud.hidden = true;
    };
  }, []);
  useFrame(({ camera, size }) => {
    const hud = layer.current;
    if (!hud) return;
    const hidden = !inRange(camera.position);
    if (hud.hidden !== hidden) hud.hidden = hidden;
    if (hidden) return;
    const view = displayCamera(camera);
    view.updateMatrixWorld();
    const point = (projection.current ??= new Vector3());
    for (let slot = 0; slot < hud.children.length; slot++) {
      const bar = hud.children[slot] as HTMLElement;
      const target = targets.current[slot];
      if (!target) {
        if (!bar.hidden) bar.hidden = true;
        continue;
      }
      const label = `${RANGE.firingLine - target.point.z} m target health`;
      if (bar.getAttribute("aria-label") !== label)
        bar.setAttribute("aria-label", label);
      const hp = TARGET_HP - target.damage;
      if (bar.getAttribute("aria-valuenow") !== String(hp)) {
        bar.setAttribute("aria-valuenow", String(hp));
        const fill = bar.firstElementChild as HTMLElement;
        fill.style.transform = `scaleX(${hp / TARGET_HP})`;
      }
      point.copy(target.point);
      point.y += 0.93; // Just above the suspension clamp.
      point.project(view);
      const x = (point.x + 1) * size.width * 0.5;
      const y = (1 - point.y) * size.height * 0.5;
      let hideBar =
        !target.visible ||
        Math.abs(point.z) > 1 ||
        Math.abs(point.x) > 1 ||
        Math.abs(point.y) > 1;
      if (!hideBar) {
        point.subVectors(target.point, camera.position);
        const distance = point.length();
        hideBar =
          cast(camera.position, point.normalize(), distance) !== undefined;
      }
      if (bar.hidden !== hideBar) bar.hidden = hideBar;
      if (!hideBar) bar.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
  });
}

function geometry() {
  return {
    clamp: clamp(),
    trolley: trolley().rotateY(Math.PI / 2),
    rod: suspension(),
  };
}

export function Targets({ environment }: { environment?: Texture }) {
  const [parts] = useState(geometry);
  const [holeMesh] = useState(() =>
    holeBatch(TARGETS.length * (TARGET_HP - 1), TARGET_RADIUS),
  );
  const [marks] = useState(() => new WeakMap<object, Matrix4>());
  const [matrix] = useState(() => new Matrix4());
  const ceramic = useCeramic(TARGET_RADIUS, 0.05, targetInk, environment);
  const range = useRangeSession();
  const carrier = useRef<InstancedMesh>(null);
  const rod = useRef<InstancedMesh>(null);
  const head = useRef<InstancedMesh>(null);
  const face = useRef<InstancedMesh>(null);
  const holeRef = useRef<InstancedMesh>(null);
  const previous = useRef<RangeTarget[]>([]);
  const trialId = useRef<string>(undefined);
  const transform = useRef<Object3D>(null);
  useTargetHealth(previous);
  useLayoutEffect(
    () => prewarmImpact(ceramic.group, holeMesh),
    [ceramic.group, holeMesh],
  );

  useFrame(() => {
    const targets = previous.current;
    const now = range.now();
    const indices = range.indices;
    const sameRun = trialId.current === range.lane?.id;
    trialId.current = range.lane?.id;
    let changed = !sameRun || targets.length !== indices.length;
    targets.length = indices.length;
    for (const [slot, index] of indices.entries()) {
      const target = range.target(index, now);
      const last = targets[slot];
      // The last hit can advance the wave before this frame. Shatter at
      // its recorded position, then reuse the instance for the next face.
      if (
        sameRun &&
        last?.visible &&
        (last.index !== index || target.damage > last.damage)
      ) {
        const impact = range.impact(last.index, now);
        const broken = impact.damage >= TARGET_HP;
        ceramic.strike(impact, broken);
        if (broken) audioManager.playCeramicSound(impact.point.toArray());
      }
      if (
        !last ||
        last.index !== index ||
        last.visible !== target.visible ||
        last.damage !== target.damage ||
        last.holes !== target.holes ||
        last.angle !== target.angle ||
        !last.point.equals(target.point)
      ) {
        targets[slot] = target;
        changed = true;
      }
    }

    // Practice targets stand still most of the time. Leave their instance
    // buffers and bounding spheres alone until something changes.
    if (!changed) return;
    const pose = (transform.current ??= new Object3D());
    const carriers = carrier.current!,
      rods = rod.current!,
      heads = head.current!,
      faces = face.current!,
      holes = holeRef.current!;
    carriers.count = rods.count = heads.count = targets.length;
    faces.count = 0;
    holes.count = 0;
    const centers = holes.geometry.attributes.targetCenter;
    const top = RANGE.railHeight - 0.16;
    for (const [slot, target] of targets.entries()) {
      const { point, angle, visible } = target;
      const bottom = point.y + 0.91;
      pose.rotation.y = 0;
      pose.scale.set(1, 1, 1);
      pose.position.set(point.x, top + 0.064, point.z);
      pose.updateMatrix();
      carriers.setMatrixAt(slot, pose.matrix);
      pose.position.set(point.x, (top + bottom) / 2, point.z);
      pose.scale.y = top - bottom;
      pose.updateMatrix();
      rods.setMatrixAt(slot, pose.matrix);

      pose.position.copy(point);
      pose.scale.y = 1;
      pose.rotation.y = angle;
      pose.updateMatrix();
      heads.setMatrixAt(slot, pose.matrix);
      if (visible) {
        faces.setMatrixAt(faces.count++, pose.matrix);
        for (const hit of target.holes ?? []) {
          let local = marks.get(hit);
          if (!local) {
            local = holePose(
              new Vector3(hit.x, hit.y, 0),
              new Vector3(0, 0, 1),
            );
            marks.set(hit, local);
          }
          centers.setXYZ(holes.count, point.x, point.y, point.z);
          holes.setMatrixAt(
            holes.count++,
            matrix.multiplyMatrices(pose.matrix, local),
          );
        }
      }
    }
    holes.visible = holes.count > 0;
    if (holes.visible)
      holes.instanceMatrix.needsUpdate = centers.needsUpdate = true;
    for (const batch of [carriers, rods, heads, faces]) {
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
    }
  }, -0.55);
  useLayoutEffect(
    () => () => {
      for (const shape of Object.values(parts)) shape.dispose();
      holeMesh.geometry.dispose();
      holeMesh.material.map?.dispose();
      holeMesh.material.dispose();
      holeMesh.dispose();
    },
    [parts, holeMesh],
  );
  return (
    <>
      <instancedMesh
        ref={carrier}
        args={[parts.trolley, undefined, TARGETS.length]}
      >
        <meshStandardMaterial vertexColors roughness={0.34} metalness={0.45} />
      </instancedMesh>
      <instancedMesh
        name="range:rods"
        ref={rod}
        args={[parts.rod, undefined, TARGETS.length]}
      >
        <meshStandardMaterial
          color="#a3b3bf"
          roughness={0.33}
          metalness={0.54}
          envMap={environment}
        />
      </instancedMesh>
      <instancedMesh
        name="range:clamps"
        ref={head}
        args={[parts.clamp, undefined, TARGETS.length]}
      >
        <meshStandardMaterial vertexColors roughness={0.32} metalness={0.36} />
      </instancedMesh>
      <instancedMesh
        name="range:targets"
        ref={face}
        args={[ceramic.face, ceramic.material, TARGETS.length]}
        receiveShadow
      />
      <primitive name="range:chips" object={ceramic.group} />
      <primitive ref={holeRef} name="range:bullet-holes" object={holeMesh} />
    </>
  );
}
